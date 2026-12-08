// ログインの状態。passkey → JWT で Synapse にログイン → 端末の取り出せない鍵を関所に登録（D-08）。
// 状態は IndexedDB に残す（鍵は取り出せないまま保存できる）。保存できない環境では、そのタブの間だけ使う（R-16）。
import { SIGN_ALG } from './core/signing.js';
import { passkeyLogin, post } from './passkey.js';

export interface Session { accessToken: string; userId: string; deviceId: string; key: CryptoKeyPair }

const DB = 'rata-session';

function run<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('s');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('s', mode);
      const req = op(tx.objectStore('s'));
      tx.oncomplete = () => { db.close(); resolve(req.result as T); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

export async function loadSession(): Promise<Session | null> {
  try {
    return (await run<Session | undefined>('readonly', (s) => s.get('current'))) ?? null;
  } catch {
    return null;
  }
}

export async function clearSession(): Promise<void> {
  try {
    await run('readwrite', (s) => s.delete('current'));
  } catch { /* 保存できない環境では消すものもない */ }
}

export async function login(): Promise<Session> {
  const pass = await passkeyLogin();
  const m = await post<{ access_token: string; user_id: string; device_id: string }>('/_matrix/client/v3/login', {
    type: 'org.matrix.login.jwt', token: pass.jwt, initial_device_display_name: 'Ratatoskr',
  });
  const key = (await crypto.subtle.generateKey(SIGN_ALG, false, ['sign', 'verify'])) as CryptoKeyPair;
  await post('/rata/device-key', { ticket: pass.ticket, publicKeyJwk: await crypto.subtle.exportKey('jwk', key.publicKey) }, m.access_token);
  const session: Session = { accessToken: m.access_token, userId: m.user_id, deviceId: m.device_id, key };
  try {
    await run('readwrite', (s) => s.put(session, 'current'));
  } catch { /* 保存できない環境では、このタブの間だけ */ }
  return session;
}
