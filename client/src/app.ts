// 画面の組み立て。関所から開いたときは Matrix の窓口、それ以外（npm run serve や ?demo）はデモ用の窓口で動く。
// 文字列はすべて textContent で入れる（innerHTML を使わない。受け取ったメッセージを HTML として解釈させないため）。

import type { BackupState } from './core/backup.js';
import { keyAction, parseSendKey, type SendKey } from './core/compose.js';
import { RELATION_LABEL, relationOf } from './core/relations.js';
import { DELETE_CONFIRM_MESSAGE, decideDelete, remainingLabel } from './core/retention.js';
import { NONHUMAN_LABEL, badgeFor, botsInRoom } from './core/sender.js';
import { startMode } from './core/startmode.js';
import type { Room, Space } from './core/types.js';
import { MockGateway } from './gateway/mock.js';
import { MatrixGateway } from './gateway/matrix.js';
import type { ChatGateway } from './gateway/types.js';
import { clearSession, loadSession, login, type Session } from './session.js';

let gw: ChatGateway;

const state = {
  spaceId: '',
  roomId: '',
  sendKey: loadSendKey(),
};

function loadSendKey(): SendKey {
  try {
    return parseSendKey(localStorage.getItem('rata.sendKey'));
  } catch {
    return parseSendKey(null);
  }
}

function saveSendKey(v: SendKey): void {
  try {
    localStorage.setItem('rata.sendKey', v);
  } catch {
    /* 保存できない環境（Tor Browser など）でも動く */
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function $(id: string): HTMLElement {
  const e = document.getElementById(id);
  if (!e) throw new Error(`#${id} がありません`);
  return e;
}

function currentSpace(): Space | undefined {
  return gw.spaces().find((s) => s.id === state.spaceId);
}

function currentRoom(): Room | undefined {
  return gw.rooms(state.spaceId).find((r) => r.id === state.roomId);
}

function renderSpaces(): void {
  const nav = $('spaces');
  nav.replaceChildren();
  for (const s of gw.spaces()) {
    const b = el('button', 'space' + (s.id === state.spaceId ? ' is-active' : ''));
    b.type = 'button';
    b.title = s.name + (s.mode === 'anonymous' ? '（匿名スペース）' : '');
    b.append(el('span', 'space-initial', s.name.slice(0, 1)));
    if (s.mode === 'anonymous') b.append(el('span', 'space-anon', '匿'));
    b.addEventListener('click', () => {
      state.spaceId = s.id;
      state.roomId = '';
      render();
    });
    nav.append(b);
  }
}

function renderRooms(): void {
  const space = currentSpace();
  $('space-name').textContent = space?.name ?? '';
  $('space-mode').textContent = space?.mode === 'anonymous' ? '匿名スペース：48時間で消えます' : '非匿名スペース：履歴を残します';
  const list = $('rooms');
  list.replaceChildren();
  const rooms = gw.rooms(state.spaceId);
  if (!state.roomId && rooms[0]) state.roomId = rooms[0].id;
  for (const r of rooms) {
    const b = el('button', 'room' + (r.id === state.roomId ? ' is-active' : ''), '# ' + r.name);
    b.type = 'button';
    b.addEventListener('click', () => {
      state.roomId = r.id;
      render();
    });
    list.append(b);
  }
}

function renderChat(): void {
  const space = currentSpace();
  const room = currentRoom();
  const accounts = gw.accounts();
  const title = $('room-title');
  const notices = $('room-notices');
  const log = $('log');
  title.textContent = room ? '# ' + room.name : 'チャットを選んでください';
  notices.replaceChildren();
  log.replaceChildren();
  if (!room || !space) return;

  const left = remainingLabel(space.mode, room, Date.now());
  if (left) notices.append(el('p', 'notice notice-anon', `匿名スペース：このチャットは自動で消えます（${left}）`));

  const bots = botsInRoom(room.members, accounts);
  if (bots.length) {
    const names = bots.map((id) => accounts.get(id)?.displayName ?? id).join('、');
    notices.append(el('p', 'notice notice-bot', `Bot が参加しています：${names}（この会話の内容は Bot の持ち主にも届きます）`));
  }

  for (const m of gw.messages(room.id)) {
    const sender = accounts.get(m.sender);
    const mine = m.sender === gw.me;
    const row = el('div', 'msg' + (mine ? ' is-mine' : ''));
    const head = el('div', 'msg-head');
    head.append(el('span', 'msg-name', sender?.displayName ?? m.sender));
    const referrals = gw.referrals();
    if (!mine && referrals && sender?.kind === 'human') {
      const rel = relationOf(gw.me, m.sender, referrals);
      if (rel !== 'self') head.append(el('span', `signal signal-${rel}`, RELATION_LABEL[rel]));
    }
    head.append(el('time', 'msg-time', new Date(m.sentAt).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })));
    const bubble = el('div', 'bubble', m.body);
    if (sender && badgeFor(sender) === 'nonhuman') {
      bubble.classList.add('is-nonhuman');
      bubble.prepend(el('span', 'nonhuman-mark', '🤖 ' + NONHUMAN_LABEL));
    }
    row.append(head, bubble);
    log.append(row);
  }
  log.scrollTop = log.scrollHeight;
}

function render(): void {
  renderSpaces();
  renderRooms();
  renderChat();
  $('delete-room').hidden = !gw.canDelete;
  ($('send-key') as HTMLSelectElement).value = state.sendKey;
}

async function sendCurrent(): Promise<void> {
  const input = $('composer') as HTMLTextAreaElement;
  const body = input.value.trim();
  if (!body || !state.roomId) return;
  input.value = '';
  $('send-error').textContent = '';
  try {
    await gw.send(state.roomId, body);
  } catch (e) {
    input.value = input.value || body; // 送れなかった文章は消さない
    $('send-error').textContent = `送れませんでした：${String(e)}`;
  }
  renderChat();
}

function bind(): void {
  const input = $('composer') as HTMLTextAreaElement;
  input.addEventListener('keydown', (e) => {
    const action = keyAction(e, state.sendKey);
    if (action === 'send') {
      e.preventDefault();
      void sendCurrent();
    } else if (action === 'newline' && state.sendKey !== 'ctrl-enter' && (e.ctrlKey || e.metaKey)) {
      // Ctrl+Enter が送信ではない設定でも、押したら改行にする
      e.preventDefault();
      const { selectionStart: s, selectionEnd: t, value } = input;
      input.value = value.slice(0, s) + '\n' + value.slice(t);
      input.selectionStart = input.selectionEnd = s + 1;
    }
  });
  $('send').addEventListener('click', () => void sendCurrent());

  $('send-key').addEventListener('change', (e) => {
    state.sendKey = parseSendKey((e.target as HTMLSelectElement).value);
    saveSendKey(state.sendKey);
  });

  $('delete-room').addEventListener('click', () => {
    const room = currentRoom();
    if (!room) return;
    const decision = decideDelete(gw.me, room, window.confirm(DELETE_CONFIRM_MESSAGE));
    if (decision.ok) {
      gw.deleteRoomHistory(room.id);
      renderChat();
    }
  });
}

function registerServiceWorker(): void {
  // Tor Browser やプライベートブラウジングでは使えないことがある。使えなくてもチャットは動く（R-16）。
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('./sw.js').catch(() => undefined);
}

function show(next: ChatGateway): void {
  gw = next;
  state.spaceId = gw.spaces()[0]?.id ?? '';
  render();
}

/** 同期の知らせが続けて来ても、描き直しは1フレームに1回 */
let queued = false;
function scheduleRender(): void {
  if (queued || !gw) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    render();
  });
}

async function signOut(): Promise<void> {
  await clearSession();
  location.reload();
}

let backup: BackupState = 'unknown';

async function refreshBackup(matrix: MatrixGateway): Promise<void> {
  backup = await matrix.backupState().catch((): BackupState => 'unknown');
  $('backup-warn').hidden = backup === 'unknown' || backup === 'ready';
  $('backup-open').hidden = backup === 'elsewhere';
  $('backup-text').textContent = backup === 'restore'
    ? 'この端末では、過去のメッセージがまだ読めません。'
    : backup === 'elsewhere'
      ? '先に、以前ログインしたアプリ（Element など）で回復キーを作ってください。作ると、ここで復元できます。'
      : '鍵のバックアップがありません。ログアウトや端末の故障で、過去のメッセージが読めなくなります。';
  $('backup-open').textContent = backup === 'restore' ? '回復キーで復元する' : 'バックアップを設定する';
}

/** R-20 の画面。設定は「回復キーを保存してもらってから」実行する */
async function openBackup(matrix: MatrixGateway): Promise<void> {
  const dialog = $('backup-dialog') as HTMLDialogElement;
  const input = $('backup-input') as HTMLInputElement;
  const saved = $('backup-saved') as HTMLInputElement;
  const run = $('backup-run') as HTMLButtonElement;
  const status = $('backup-status');
  const restoring = backup === 'restore';
  const generated = restoring ? null : await matrix.newRecoveryKey();
  $('backup-setup').hidden = restoring;
  $('backup-restore').hidden = !restoring;
  $('backup-key').textContent = generated?.encodedPrivateKey ?? '';
  input.value = '';
  saved.checked = false;
  status.textContent = '';
  run.textContent = restoring ? '復元する' : '設定する';
  run.hidden = false;
  run.disabled = !restoring;
  saved.onchange = () => (run.disabled = !saved.checked);
  run.onclick = () => {
    run.disabled = true;
    status.textContent = '処理しています…';
    const work = generated
      ? matrix.setupBackup(generated).then(() => '設定しました。')
      : matrix.restoreBackup(input.value).then((n) => `復元しました（鍵 ${n} 件）。`);
    void work.then(
      (message) => {
        status.textContent = message;
        run.hidden = true;
        void refreshBackup(matrix);
        scheduleRender();
      },
      (e) => {
        status.textContent = e instanceof Error ? e.message : String(e);
        run.disabled = false;
      },
    );
  };
  dialog.showModal();
}

async function connect(session: Session): Promise<void> {
  let current: MatrixGateway | undefined;
  const changed = () => {
    scheduleRender();
    if (current) void refreshBackup(current);
  };
  const matrix = await MatrixGateway.start(session, changed, () => void signOut());
  current = matrix;
  $('backup-open').addEventListener('click', () => void openBackup(matrix));
  $('backup-close').addEventListener('click', () => ($('backup-dialog') as HTMLDialogElement).close());
  $('login-screen').hidden = true;
  $('me').textContent = session.userId;
  $('account').hidden = false;
  $('logout').addEventListener('click', () => {
    const warning = backup === 'ready'
      ? 'ログアウトすると、この端末の鍵は消えます。過去のメッセージを読むには回復キーが必要です。ログアウトしますか？'
      : 'ログアウトすると、この端末の暗号の鍵も消え、過去のメッセージは読めなくなることがあります。ログアウトしますか？';
    if (!window.confirm(warning)) return;
    // 関所に届かなくても、この端末の状態は消す
    void matrix.logout().catch(() => undefined).then(signOut);
  });
  show(matrix);
}

function showLogin(message = ''): void {
  $('login-screen').hidden = false;
  $('login-error').textContent = message;
}

async function main(): Promise<void> {
  bind();
  registerServiceWorker();
  const demoRequested = new URLSearchParams(location.search).has('demo');
  const status = demoRequested ? null : await fetch('/_matrix/client/versions').then((r) => r.status, () => null);
  const mode = startMode(demoRequested, status);
  if (mode === 'offline') {
    $('login').textContent = 'もう一度つなぐ';
    $('login').addEventListener('click', () => location.reload());
    showLogin('サーバーにつながりません。サーバーが起動しているか、通信を確かめてください。');
    return;
  }
  if (mode === 'demo') {
    $('demo-note').hidden = false;
    show(new MockGateway());
    return;
  }
  const button = $('login') as HTMLButtonElement;
  button.addEventListener('click', () => {
    button.disabled = true; // passkey の確認中にもう一度押せないようにする
    $('login-error').textContent = '';
    void login()
      .then(connect)
      .catch((e) => showLogin(`ログインできませんでした：${String(e)}`))
      .finally(() => (button.disabled = false));
  });
  const saved = await loadSession();
  if (!saved) return showLogin();
  await connect(saved).catch((e) => showLogin(`つなぎ直せませんでした：${String(e)}`));
}

void main();
