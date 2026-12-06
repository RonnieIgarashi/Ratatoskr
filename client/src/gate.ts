// 関所の試しの画面（gate.html）。passkey の登録・ログイン → Synapse に JWT でログイン → 端末の鍵を登録 → 署名して送る、を順に試す。
// 紹介リンク（#join=…）から開いたときは、ユーザー名を決めて passkey を作り、新しく参加する（R-01・D-10）。
// 第0段階の確認用。送る本文は暗号化していない（暗号化は第1段階で Matrix の SDK を入れてから）。
import { fromB64u, signRequest, toB64u, SIGN_ALG } from './core/signing.js';

interface Session { accessToken: string; userId: string; deviceId: string; key: CryptoKeyPair }
let session: Session | null = null;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const hashParams = new URLSearchParams(location.hash.slice(1));
const enrollCode = hashParams.get('enroll');
const joinCode = hashParams.get('join');

function log(text: string, kind: 'ok' | 'ng' | 'info' = 'info'): void {
  const li = document.createElement('li');
  li.className = kind;
  li.textContent = `${new Date().toLocaleTimeString('ja-JP')} ${kind === 'ok' ? '✅' : kind === 'ng' ? '❌' : '・'} ${text}`;
  $('log').prepend(li);
}

async function post<T>(path: string, body: unknown, token?: string): Promise<T> {
  const r = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const j = (await r.json()) as T & { error?: string };
  if (!r.ok) throw new Error(`${r.status} ${j.error ?? ''}`);
  return j;
}

// ---- passkey（WebAuthn）の JSON と ArrayBuffer の変換 ----

interface CredDescJSON { id: string; type: 'public-key'; transports?: string[] }
interface CreationJSON { challenge: string; user: { id: string; name: string; displayName: string }; excludeCredentials?: CredDescJSON[]; [k: string]: unknown }
interface RequestJSON { challenge: string; allowCredentials?: CredDescJSON[]; [k: string]: unknown }

const desc = (c: CredDescJSON): PublicKeyCredentialDescriptor => ({ ...c, id: fromB64u(c.id), transports: c.transports as AuthenticatorTransport[] | undefined });

/** passkey を作り、関所に送る形（JSON）にする */
async function createPasskey(o: CreationJSON) {
  const cred = (await navigator.credentials.create({
    publicKey: { ...(o as unknown as PublicKeyCredentialCreationOptions), challenge: fromB64u(o.challenge), user: { ...o.user, id: fromB64u(o.user.id) }, excludeCredentials: (o.excludeCredentials ?? []).map(desc) },
  })) as PublicKeyCredential;
  const r = cred.response as AuthenticatorAttestationResponse;
  return {
    id: cred.id, rawId: toB64u(cred.rawId), type: 'public-key',
    response: { clientDataJSON: toB64u(r.clientDataJSON), attestationObject: toB64u(r.attestationObject), transports: r.getTransports?.() ?? [] },
    clientExtensionResults: cred.getClientExtensionResults(), authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
  };
}

async function join(): Promise<void> {
  if (!joinCode) return;
  const username = $<HTMLInputElement>('join-name').value.trim();
  try {
    const o = await post<CreationJSON>('/rata/join/options', { code: joinCode, username });
    const response = await createPasskey(o);
    const res = await post<{ userId: string; inviter: string }>('/rata/join/verify', { code: joinCode, username, response });
    history.replaceState(null, '', location.pathname); // 使い終わった紹介リンクを URL から消す
    $('join-area').hidden = true;
    log(`${res.userId} として参加しました（${res.inviter} と Friend）。次は「passkey でログイン」`, 'ok');
  } catch (e) {
    log(`参加に失敗：${String(e)}`, 'ng');
  }
}

async function createInvite(): Promise<void> {
  if (!session) return;
  try {
    const path = '/rata/invite';
    const body = new TextEncoder().encode('{}');
    const headers: Record<string, string> = { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json', ...(await signRequest(session.key.privateKey, 'POST', path, body, Date.now())) };
    const r = await fetch(path, { method: 'POST', headers, body });
    const j = (await r.json()) as { url?: string; expiresAt?: number; error?: string };
    if (!r.ok) throw new Error(`${r.status} ${j.error ?? ''}`);
    const out = $<HTMLInputElement>('invite-url');
    out.value = j.url!;
    out.hidden = false;
    out.select();
    log(`紹介リンクを作りました（${new Date(j.expiresAt!).toLocaleString('ja-JP')} まで）。相手にだけ渡してください`, 'ok');
  } catch (e) {
    log(`紹介リンクを作れませんでした：${String(e)}`, 'ng');
  }
}

async function enroll(): Promise<void> {
  if (!enrollCode) return;
  try {
    const o = await post<CreationJSON>('/rata/enroll/options', { code: enrollCode });
    const response = await createPasskey(o);
    const res = await post<{ username: string }>('/rata/enroll/verify', { code: enrollCode, response });
    history.replaceState(null, '', location.pathname); // 使い終わった登録コードを URL から消す
    $('enroll').hidden = true;
    log(`@${res.username} の passkey を登録しました。次は「passkey でログイン」`, 'ok');
  } catch (e) {
    log(`passkey の登録に失敗：${String(e)}`, 'ng');
  }
}

async function login(): Promise<void> {
  try {
    const o = await post<RequestJSON>('/rata/login/options', {});
    const cred = (await navigator.credentials.get({
      publicKey: { ...(o as unknown as PublicKeyCredentialRequestOptions), challenge: fromB64u(o.challenge), allowCredentials: (o.allowCredentials ?? []).map(desc) },
    })) as PublicKeyCredential;
    const r = cred.response as AuthenticatorAssertionResponse;
    const pass = await post<{ jwt: string; ticket: string; userId: string }>('/rata/login/verify', {
      response: {
        id: cred.id, rawId: toB64u(cred.rawId), type: 'public-key',
        response: { clientDataJSON: toB64u(r.clientDataJSON), authenticatorData: toB64u(r.authenticatorData), signature: toB64u(r.signature), userHandle: r.userHandle ? toB64u(r.userHandle) : undefined },
        clientExtensionResults: cred.getClientExtensionResults(), authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
      },
    });
    log(`passkey で ${pass.userId} と確かめました`, 'ok');

    const m = await post<{ access_token: string; user_id: string; device_id: string }>('/_matrix/client/v3/login', {
      type: 'org.matrix.login.jwt', token: pass.jwt, initial_device_display_name: 'Ratatoskr 関所テスト',
    });
    log(`Synapse に JWT でログインしました（端末 ${m.device_id}）`, 'ok');

    // 取り出せない鍵を作る。公開鍵だけを関所に渡す
    const key = (await crypto.subtle.generateKey(SIGN_ALG, false, ['sign', 'verify'])) as CryptoKeyPair;
    const publicKeyJwk = await crypto.subtle.exportKey('jwk', key.publicKey);
    await post('/rata/device-key', { ticket: pass.ticket, publicKeyJwk }, m.access_token);
    session = { accessToken: m.access_token, userId: m.user_id, deviceId: m.device_id, key };
    log('この端末の鍵を関所に登録しました（秘密鍵は取り出せません）', 'ok');
    $('who').textContent = `${m.user_id}（端末 ${m.device_id}）`;
    $('invite-area').hidden = false;
    await loadRooms();
  } catch (e) {
    log(`ログインに失敗：${String(e)}`, 'ng');
  }
}

async function loadRooms(): Promise<void> {
  if (!session) return;
  const r = await fetch('/_matrix/client/v3/joined_rooms', { headers: { authorization: `Bearer ${session.accessToken}` } });
  const { joined_rooms: rooms } = (await r.json()) as { joined_rooms: string[] };
  const sel = $<HTMLSelectElement>('room');
  sel.replaceChildren();
  for (const id of rooms) {
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = id;
    try {
      const n = await fetch(`/_matrix/client/v3/rooms/${encodeURIComponent(id)}/state/m.room.name`, { headers: { authorization: `Bearer ${session.accessToken}` } });
      if (n.ok) opt.textContent = ((await n.json()) as { name: string }).name;
    } catch { /* 名前がなければ ID のまま */ }
    sel.append(opt);
  }
  $('send-area').hidden = rooms.length === 0;
  if (rooms.length === 0) log('参加している部屋がありません。Element で部屋に招待してください', 'info');
}

async function send(signed: boolean): Promise<void> {
  if (!session) return;
  const room = $<HTMLSelectElement>('room').value;
  const text = $<HTMLInputElement>('text').value.trim() || '（関所テスト）';
  const path = `/_matrix/client/v3/rooms/${encodeURIComponent(room)}/send/m.room.message/rata${Date.now()}`;
  const body = new TextEncoder().encode(JSON.stringify({ msgtype: 'm.text', body: text }));
  const headers: Record<string, string> = { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json' };
  if (signed) Object.assign(headers, await signRequest(session.key.privateKey, 'PUT', path, body, Date.now()));
  const r = await fetch(path, { method: 'PUT', headers, body });
  const j = (await r.json()) as { event_id?: string; error?: string };
  if (r.ok) log(`${signed ? '署名つき' : '署名なし'}で送れました（${j.event_id}）`, signed ? 'ok' : 'ng');
  else log(`${signed ? '署名つき' : '署名なし'}は関所で止まりました：${r.status} ${j.error ?? ''}`, signed ? 'ng' : 'ok');
}

$('enroll').hidden = !enrollCode;
$('join-area').hidden = !joinCode;
$('join').addEventListener('click', () => void join());
$('invite').addEventListener('click', () => void createInvite());
$('enroll').addEventListener('click', () => void enroll());
$('login').addEventListener('click', () => void login());
$('send-signed').addEventListener('click', () => void send(true));
$('send-unsigned').addEventListener('click', () => void send(false));
if (!window.PublicKeyCredential) log('このブラウザは passkey に対応していません', 'ng');
