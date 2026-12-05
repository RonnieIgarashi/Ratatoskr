// R-11 関所（案 A）の署名。画面（client）と関所（services/gate）が同じものを使う。
// 暗号の処理そのものは WebCrypto（ECDSA P-256・SHA-256）に任せ、ここでは「何に署名するか」と「どの要求に要るか」だけを決める。

export const SIGNATURE_VERSION = 'RATA1';
export const HEADER_TS = 'x-rata-ts';
export const HEADER_SIG = 'x-rata-sig';
/** 署名の時刻のずれの許容（前後） */
export const FRESHNESS_MS = 60_000;

export const SIGN_ALG: EcKeyImportParams = { name: 'ECDSA', namedCurve: 'P-256' };
export const SIGN_PARAMS: EcdsaParams = { name: 'ECDSA', hash: 'SHA-256' };

/** 署名する文字列。メソッドは大文字、パスはクエリ込みで、要求したとおりの形 */
export function canonicalRequest(method: string, pathWithQuery: string, ts: number, bodySha256B64u: string): string {
  return [SIGNATURE_VERSION, method.toUpperCase(), pathWithQuery, String(ts), bodySha256B64u].join('\n');
}

export type GateRoute =
  | 'gate' // 関所自身の窓口（/rata/*）
  | 'static' // 画面のファイル
  | 'pass' // 署名なしで中継してよい（読む・ログイン）
  | 'sign' // 署名がないと中継しない（トークン付きの書き込み）
  | 'block'; // 関所では受け付けない

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** 関所が要求をどう扱うか。hasToken は Authorization ヘッダーがあるか */
export function classify(method: string, pathWithQuery: string, hasToken: boolean): GateRoute {
  const m = method.toUpperCase();
  const path = pathWithQuery.split('?')[0];
  if (path.startsWith('/rata/')) return 'gate';
  if (path.startsWith('/_synapse/admin')) return 'block';
  if (!path.startsWith('/_matrix/') && !path.startsWith('/_synapse/')) return 'static';
  // 登録は紹介リンク（関所）からだけ。Synapse の登録窓口は使わせない
  if (/^\/_matrix\/client\/[^/]+\/register(\/|$)/.test(path) && !READ_METHODS.has(m)) return 'block';
  // トークンを URL に載せる書き込みは、署名の確認をすり抜けやすいので受け付けない
  if (!READ_METHODS.has(m) && /[?&]access_token=/.test(pathWithQuery)) return 'block';
  if (READ_METHODS.has(m)) return 'pass';
  return hasToken ? 'sign' : 'pass';
}

/** 署名の時刻が許容の範囲か */
export function isFresh(ts: number, now: number, windowMs: number = FRESHNESS_MS): boolean {
  return Number.isFinite(ts) && Math.abs(now - ts) <= windowMs;
}

export function toB64u(bytes: ArrayBuffer | Uint8Array): string {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (const b of u8) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64u(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function sha256B64u(body: Uint8Array<ArrayBuffer>): Promise<string> {
  return toB64u(await crypto.subtle.digest('SHA-256', body));
}

/** 端末の秘密鍵で要求に署名し、付けるヘッダーを返す（画面側で使う） */
export async function signRequest(
  privateKey: CryptoKey, method: string, pathWithQuery: string, body: Uint8Array<ArrayBuffer>, now: number,
): Promise<Record<string, string>> {
  const data = new TextEncoder().encode(canonicalRequest(method, pathWithQuery, now, await sha256B64u(body)));
  const sig = await crypto.subtle.sign(SIGN_PARAMS, privateKey, data);
  return { [HEADER_TS]: String(now), [HEADER_SIG]: toB64u(sig) };
}

export type SignatureCheck = 'ok' | 'missing' | 'stale' | 'replayed' | 'bad';

/** 関所側の確認。seen は使い回しの検出に使う（署名ごとに1回だけ通す） */
export async function verifyRequest(
  publicJwk: JsonWebKey, method: string, pathWithQuery: string, body: Uint8Array<ArrayBuffer>,
  tsHeader: string | undefined, sigHeader: string | undefined, now: number, seen: ReplayGuard,
): Promise<SignatureCheck> {
  if (!tsHeader || !sigHeader) return 'missing';
  const ts = Number(tsHeader);
  if (!isFresh(ts, now)) return 'stale';
  let ok = false;
  try {
    const key = await crypto.subtle.importKey('jwk', publicJwk, SIGN_ALG, false, ['verify']);
    const data = new TextEncoder().encode(canonicalRequest(method, pathWithQuery, ts, await sha256B64u(body)));
    ok = await crypto.subtle.verify(SIGN_PARAMS, key, fromB64u(sigHeader), data);
  } catch {
    return 'bad';
  }
  if (!ok) return 'bad';
  if (!seen.claim(sigHeader, now)) return 'replayed';
  return 'ok';
}

/** 一度通した署名を、許容の時間が過ぎるまで覚えておく */
export class ReplayGuard {
  private readonly seen = new Map<string, number>();
  constructor(private readonly windowMs: number = FRESHNESS_MS) {}

  /** 初めての署名なら true（覚える）、使い回しなら false */
  claim(sig: string, now: number): boolean {
    for (const [s, exp] of this.seen) if (exp < now) this.seen.delete(s);
    if (this.seen.has(sig)) return false;
    this.seen.set(sig, now + 2 * this.windowMs);
    return true;
  }
}
