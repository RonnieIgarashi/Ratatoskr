// 端末の確認ページ（check.html）。iPhone などで、Ratatoskr の暗号と関所に必要な機能が使えるかを確かめる。
// 判定は core/devicecheck.ts。ここは機能を試して結果を並べるだけ。外部には何も送らない。
import { keySurvival, verdict, REQUIRED, type CheckId, type CheckResult } from './core/devicecheck.js';

const LABELS: Record<CheckId, string> = {
  secure: '安全な接続（HTTPS）',
  indexeddb: 'ブラウザ内のデータベース（IndexedDB）',
  cryptokey: '取り出せない鍵を作って署名（関所 案A）',
  keysurvival: '日を置いても鍵が残るか',
  persist: '保存を消されにくくする設定',
  wasm: '暗号処理の部品（WASM）',
  webauthn: 'passkey（Face ID など）',
  standalone: 'ホーム画面から開いたか',
};

const DB = 'rata-device-check';
const STORE = 'keys';
const RECORD = 'device';

interface Saved {
  pair: CryptoKeyPair;
  firstSavedAt: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idb<T>(db: IDBDatabase, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  });
}

const ALG: EcKeyGenParams = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGN: EcdsaParams = { name: 'ECDSA', hash: 'SHA-256' };

async function signs(pair: CryptoKeyPair): Promise<boolean> {
  const data = new TextEncoder().encode('ratatoskr-device-check');
  const sig = await crypto.subtle.sign(SIGN, pair.privateKey, data);
  return crypto.subtle.verify(SIGN, pair.publicKey, sig, data);
}

async function checkKeys(results: CheckResult[]): Promise<void> {
  let db: IDBDatabase;
  try {
    db = await openDb();
    results.push({ id: 'indexeddb', status: 'ok', detail: '開けました' });
  } catch (e) {
    results.push({ id: 'indexeddb', status: 'ng', detail: `開けません：${String(e)}` });
    return;
  }
  try {
    const saved = await idb<Saved | undefined>(db, 'readonly', (s) => s.get(RECORD));
    if (saved) {
      results.push(keySurvival(saved.firstSavedAt, Date.now(), await signs(saved.pair)));
      results.push({ id: 'cryptokey', status: saved.pair.privateKey.extractable ? 'ng' : 'ok', detail: saved.pair.privateKey.extractable ? '鍵が取り出せる状態でした' : '保存してあった取り出せない鍵で署名しました' });
      return;
    }
    const pair = await crypto.subtle.generateKey(ALG, false, ['sign', 'verify']);
    let exported = true;
    try {
      await crypto.subtle.exportKey('pkcs8', pair.privateKey);
    } catch {
      exported = false;
    }
    const ok = !exported && (await signs(pair));
    await idb(db, 'readwrite', (s) => s.put({ pair, firstSavedAt: Date.now() } satisfies Saved, RECORD));
    results.push({ id: 'cryptokey', status: ok ? 'ok' : 'ng', detail: ok ? '鍵を作って保存し、署名できました。鍵は取り出せません' : '鍵が取り出せてしまう、または署名できません' });
    results.push(keySurvival(null, Date.now(), false));
  } catch (e) {
    results.push({ id: 'cryptokey', status: 'ng', detail: `失敗：${String(e)}` });
  }
}

async function checkWasm(): Promise<CheckResult> {
  try {
    // いちばん小さい WASM（中身なし）。CSP の 'wasm-unsafe-eval' がないと失敗する
    await WebAssembly.instantiate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
    return { id: 'wasm', status: 'ok', detail: '動きました' };
  } catch (e) {
    return { id: 'wasm', status: 'ng', detail: `動きません：${String(e)}` };
  }
}

async function checkPersist(): Promise<CheckResult> {
  if (!navigator.storage?.persist) return { id: 'persist', status: 'warn', detail: 'この機能はありません' };
  try {
    const granted = (await navigator.storage.persisted()) || (await navigator.storage.persist());
    const est = await navigator.storage.estimate();
    const mb = est.quota ? `（使える容量 約${Math.round(est.quota / 1024 / 1024)}MB）` : '';
    return { id: 'persist', status: granted ? 'ok' : 'warn', detail: (granted ? '認められました' : '認められませんでした（ホーム画面から開くと変わることがあります）') + mb };
  } catch (e) {
    return { id: 'persist', status: 'warn', detail: `確かめられません：${String(e)}` };
  }
}

async function checkWebAuthn(): Promise<CheckResult> {
  if (!window.PublicKeyCredential) return { id: 'webauthn', status: 'ng', detail: 'この機能はありません' };
  try {
    const ok = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    return { id: 'webauthn', status: ok ? 'ok' : 'ng', detail: ok ? 'この端末の生体認証で使えます' : 'この端末では使えません' };
  } catch (e) {
    return { id: 'webauthn', status: 'ng', detail: `確かめられません：${String(e)}` };
  }
}

function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

const MARK = { ok: '✅', ng: '❌', warn: '⚠️', pending: '⏳' } as const;
const VERDICT = {
  ready: 'この端末なら、Ratatoskr の暗号と関所を動かせます',
  blocked: 'この端末では、必要な機能が足りません',
  unknown: 'まだ判断できません',
} as const;

function render(results: CheckResult[]): void {
  const list = document.getElementById('results')!;
  list.replaceChildren();
  const order = Object.keys(LABELS) as CheckId[];
  for (const r of [...results].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))) {
    const li = document.createElement('li');
    const head = document.createElement('strong');
    head.textContent = `${MARK[r.status]} ${LABELS[r.id]}${REQUIRED.includes(r.id) ? '' : '（参考）'}`;
    const p = document.createElement('p');
    p.textContent = r.detail;
    li.append(head, p);
    list.append(li);
  }
  document.getElementById('verdict')!.textContent = VERDICT[verdict(results)];
  document.getElementById('env')!.textContent = `${navigator.userAgent} ／ ${new Date().toLocaleString('ja-JP')}`;
}

async function main(): Promise<void> {
  const results: CheckResult[] = [];
  results.push({ id: 'secure', status: window.isSecureContext ? 'ok' : 'ng', detail: window.isSecureContext ? '安全な接続です' : 'HTTPS で開いてください' });
  results.push({ id: 'standalone', status: isStandalone() ? 'ok' : 'warn', detail: isStandalone() ? 'ホーム画面から開いています' : 'ブラウザで開いています。共有ボタン →「ホーム画面に追加」からも試してください' });
  if (window.isSecureContext && crypto.subtle) await checkKeys(results);
  else results.push({ id: 'cryptokey', status: 'ng', detail: '安全な接続でないため試せません' });
  results.push(await checkWasm(), await checkPersist(), await checkWebAuthn());
  render(results);
}

document.getElementById('rerun')?.addEventListener('click', () => void main());
void main();
