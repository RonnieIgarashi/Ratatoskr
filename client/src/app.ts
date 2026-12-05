// 画面の組み立て。いまはデモ用の窓口（MockGateway）で動く。Matrix の窓口は第1段階で差し替える。
// 文字列はすべて textContent で入れる（innerHTML を使わない。受け取ったメッセージを HTML として解釈させないため）。

import { keyAction, type SendKey } from './core/compose.js';
import { RELATION_LABEL, relationOf } from './core/relations.js';
import { DELETE_CONFIRM_MESSAGE, decideDelete, remainingLabel } from './core/retention.js';
import { NONHUMAN_LABEL, badgeFor, botsInRoom } from './core/sender.js';
import type { Room, Space } from './core/types.js';
import { MockGateway } from './gateway/mock.js';
import type { ChatGateway } from './gateway/types.js';

const gw: ChatGateway = new MockGateway();

const state = {
  spaceId: gw.spaces()[0]?.id ?? '',
  roomId: '',
  sendKey: loadSendKey(),
};

function loadSendKey(): SendKey {
  try {
    return localStorage.getItem('rata.sendKey') === 'ctrl-enter' ? 'ctrl-enter' : 'enter';
  } catch {
    return 'enter';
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
    if (!mine && sender?.kind === 'human') {
      const rel = relationOf(gw.me, m.sender, gw.referrals());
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
  ($('send-key') as HTMLSelectElement).value = state.sendKey;
}

function sendCurrent(): void {
  const input = $('composer') as HTMLTextAreaElement;
  const body = input.value.trim();
  if (!body || !state.roomId) return;
  gw.send(state.roomId, body);
  input.value = '';
  renderChat();
}

function bind(): void {
  const input = $('composer') as HTMLTextAreaElement;
  input.addEventListener('keydown', (e) => {
    const action = keyAction(e, state.sendKey);
    if (action === 'send') {
      e.preventDefault();
      sendCurrent();
    } else if (action === 'newline' && state.sendKey === 'enter' && (e.ctrlKey || e.metaKey)) {
      // Enter 送信の設定で Ctrl+Enter を押したときも改行にする
      e.preventDefault();
      const { selectionStart: s, selectionEnd: t, value } = input;
      input.value = value.slice(0, s) + '\n' + value.slice(t);
      input.selectionStart = input.selectionEnd = s + 1;
    }
  });
  $('send').addEventListener('click', sendCurrent);

  $('send-key').addEventListener('change', (e) => {
    state.sendKey = (e.target as HTMLSelectElement).value === 'ctrl-enter' ? 'ctrl-enter' : 'enter';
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

bind();
render();
registerServiceWorker();
