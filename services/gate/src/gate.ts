// 関所（gate）。画面と Synapse のあいだに立ち、次のことをする（docs/ARCHITECTURE.md「関所のしくみ」）。
// - passkey での登録とログイン（D-08）。ログインできたら Synapse 用の JWT と、端末の鍵を登録するための1回限りの券を渡す
// - 端末の鍵（取り出せない鍵）の公開鍵を、Matrix の端末ごとに記録する
// - トークン付きの書き込みは、端末の鍵の署名を確かめてから Synapse へ中継する（R-11・D-07）
// - Synapse の登録窓口と管理 API は通さない
// - 画面のファイル（client/public）を配る
import { randomBytes, createHash } from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import http from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { SignJWT } from 'jose';
import { classify, verifyRequest, ReplayGuard, HEADER_SIG, HEADER_TS, toB64u, fromB64u } from '../../../client/src/core/signing.js';
import type { GateConfig } from './config.js';
import { Store, deviceKeyId, hashCode } from './store.js';

const CHALLENGE_TTL_MS = 5 * 60_000;
const TICKET_TTL_MS = 2 * 60_000;
const WHOAMI_TTL_MS = 60_000;
const MAX_BODY = 50 * 1024 * 1024;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json',
  '.map': 'application/json',
};

interface Whoami { userId: string; deviceId: string }

class HttpError extends Error {
  constructor(readonly status: number, readonly errcode: string, message: string, readonly rata?: string) { super(message); }
}

export function createGate(cfg: GateConfig): http.Server {
  const store = new Store(cfg.dataFile);
  const replay = new ReplayGuard();
  const challenges = new Map<string, { kind: 'enroll' | 'login'; codeHash?: string; expiresAt: number }>();
  const tickets = new Map<string, { username: string; expiresAt: number }>();
  const whoamiCache = new Map<string, { value: Whoami; expiresAt: number }>();
  const publicDir = join(cfg.root, 'client', 'public');

  const prune = (now: number) => {
    for (const m of [challenges, tickets, whoamiCache] as Map<string, { expiresAt: number }>[]) {
      for (const [k, v] of m) if (v.expiresAt < now) m.delete(k);
    }
  };

  const takeChallenge = (kind: 'enroll' | 'login', codeHash?: string) => (c: string): boolean => {
    const ch = challenges.get(c);
    if (!ch || ch.kind !== kind || ch.expiresAt < Date.now() || ch.codeHash !== codeHash) return false;
    challenges.delete(c); // 1回限り
    return true;
  };

  const localpart = (userId: string) => userId.slice(1).split(':')[0];

  async function whoami(token: string): Promise<Whoami> {
    const key = createHash('sha256').update(token).digest('base64url');
    const hit = whoamiCache.get(key);
    if (hit && hit.expiresAt > Date.now()) return hit.value;
    const r = await fetch(`${cfg.synapse}/_matrix/client/v3/account/whoami`, { headers: { authorization: `Bearer ${token}` } });
    if (!r.ok) throw new HttpError(401, 'M_UNKNOWN_TOKEN', 'トークンが無効です');
    const j = (await r.json()) as { user_id: string; device_id?: string };
    if (!j.device_id) throw new HttpError(403, 'M_FORBIDDEN', '端末のないトークンは使えません', 'no_device');
    const value = { userId: j.user_id, deviceId: j.device_id };
    whoamiCache.set(key, { value, expiresAt: Date.now() + WHOAMI_TTL_MS });
    return value;
  }

  // ---- 関所の窓口（/rata/*） ----

  async function enrollOptions(body: { code?: string }) {
    const codeHash = hashCode(String(body.code ?? ''));
    const invite = store.read().invites[codeHash];
    if (!invite || invite.expiresAt < Date.now()) throw new HttpError(403, 'M_FORBIDDEN', '登録コードが無効か、期限切れです', 'invite_invalid');
    const user = store.update((d) => (d.users[invite.username] ??= { webauthnUserId: toB64u(randomBytes(16)), credentials: [] }));
    const options = await generateRegistrationOptions({
      rpName: cfg.rpName, rpID: cfg.rpId, userName: invite.username, userDisplayName: invite.username,
      userID: fromB64u(user.webauthnUserId), attestationType: 'none',
      excludeCredentials: user.credentials.map((c) => ({ id: c.id, transports: c.transports })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
    challenges.set(options.challenge, { kind: 'enroll', codeHash, expiresAt: Date.now() + CHALLENGE_TTL_MS });
    return options;
  }

  async function enrollVerify(body: { code?: string; response?: RegistrationResponseJSON }) {
    const codeHash = hashCode(String(body.code ?? ''));
    const invite = store.read().invites[codeHash];
    if (!invite || invite.expiresAt < Date.now() || !body.response) throw new HttpError(403, 'M_FORBIDDEN', '登録コードが無効か、期限切れです', 'invite_invalid');
    const v = await webauthn(() => verifyRegistrationResponse({
      response: body.response!, expectedChallenge: takeChallenge('enroll', codeHash),
      expectedOrigin: cfg.origin, expectedRPID: cfg.rpId, requireUserVerification: true,
    }));
    if (!v.verified) throw new HttpError(403, 'M_FORBIDDEN', 'passkey を確かめられませんでした', 'webauthn_failed');
    const c = v.registrationInfo.credential;
    store.update((d) => {
      d.users[invite.username].credentials.push({ id: c.id, publicKey: toB64u(c.publicKey), counter: c.counter, transports: c.transports, createdAt: Date.now() });
      delete d.invites[codeHash]; // 登録コードは1回限り
    });
    return { ok: true, username: invite.username };
  }

  async function loginOptions() {
    const options = await generateAuthenticationOptions({ rpID: cfg.rpId, userVerification: 'required' });
    challenges.set(options.challenge, { kind: 'login', expiresAt: Date.now() + CHALLENGE_TTL_MS });
    return options;
  }

  async function loginVerify(body: { response?: AuthenticationResponseJSON }) {
    const res = body.response;
    if (!res) throw new HttpError(400, 'M_BAD_JSON', '応答がありません');
    const data = store.read();
    const found = Object.entries(data.users).flatMap(([username, u]) => u.credentials.filter((c) => c.id === res.id).map((c) => ({ username, c })))[0];
    if (!found) throw new HttpError(403, 'M_FORBIDDEN', 'この passkey は登録されていません', 'unknown_credential');
    const v = await webauthn(() => verifyAuthenticationResponse({
      response: res, expectedChallenge: takeChallenge('login'), expectedOrigin: cfg.origin, expectedRPID: cfg.rpId,
      credential: { id: found.c.id, publicKey: fromB64u(found.c.publicKey), counter: found.c.counter },
      requireUserVerification: true,
    }));
    if (!v.verified) throw new HttpError(403, 'M_FORBIDDEN', 'passkey を確かめられませんでした', 'webauthn_failed');
    store.update((d) => {
      const c = d.users[found.username].credentials.find((x) => x.id === found.c.id);
      if (c) c.counter = v.authenticationInfo.newCounter;
    });
    const jwt = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(found.username)
      .setIssuer('ratatoskr-gate').setAudience('ratatoskr').setIssuedAt().setExpirationTime('2m').sign(cfg.jwtSecret);
    const ticket = toB64u(randomBytes(24));
    tickets.set(ticket, { username: found.username, expiresAt: Date.now() + TICKET_TTL_MS });
    return { jwt, ticket, userId: `@${found.username}:${cfg.serverName}` };
  }

  async function registerDeviceKey(body: { ticket?: string; publicKeyJwk?: JsonWebKey }, token: string | undefined) {
    if (!token) throw new HttpError(401, 'M_MISSING_TOKEN', 'ログインしてから登録してください');
    const me = await whoami(token);
    const t = tickets.get(String(body.ticket ?? ''));
    tickets.delete(String(body.ticket ?? '')); // 成否にかかわらず1回限り
    if (!t || t.expiresAt < Date.now() || t.username !== localpart(me.userId)) {
      throw new HttpError(403, 'M_FORBIDDEN', '端末の鍵を登録する券が無効です。passkey でログインし直してください', 'ticket_invalid');
    }
    const jwk = body.publicKeyJwk;
    if (!jwk || jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.x || !jwk.y || 'd' in jwk) {
      throw new HttpError(400, 'M_BAD_JSON', '公開鍵の形が正しくありません（P-256 の公開鍵だけを送る）');
    }
    store.update((d) => { d.deviceKeys[deviceKeyId(me.userId, me.deviceId)] = { jwk: { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }, createdAt: Date.now() }; });
    return { ok: true, userId: me.userId, deviceId: me.deviceId };
  }

  // ---- 中継 ----

  function forward(req: http.IncomingMessage, res: http.ServerResponse, body: Buffer): void {
    const headers: http.OutgoingHttpHeaders = { ...req.headers };
    for (const h of ['host', 'connection', HEADER_TS, HEADER_SIG]) delete headers[h];
    headers['x-forwarded-for'] = req.socket.remoteAddress ?? '';
    headers['content-length'] = String(body.length);
    const up = http.request(new URL(req.url ?? '/', cfg.synapse), { method: req.method, headers }, (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers);
      r.pipe(res);
    });
    up.on('error', () => sendJson(res, 502, { errcode: 'M_UNKNOWN', error: 'Synapse に届きません' }));
    up.end(body);
  }

  async function guarded(req: http.IncomingMessage, res: http.ServerResponse, body: Buffer, token: string): Promise<void> {
    const me = await whoami(token);
    const key = store.read().deviceKeys[deviceKeyId(me.userId, me.deviceId)];
    if (!key) throw new HttpError(403, 'M_FORBIDDEN', 'この端末の鍵が登録されていません。passkey でログインし直してください', 'device_not_enrolled');
    const check = await verifyRequest(
      key.jwk, req.method ?? 'GET', req.url ?? '/', new Uint8Array(body),
      header(req, HEADER_TS), header(req, HEADER_SIG), Date.now(), replay,
    );
    if (check !== 'ok') throw new HttpError(403, 'M_FORBIDDEN', `端末の鍵の署名を確かめられません（${check}）`, `signature_${check}`);
    forward(req, res, body);
  }

  // ---- 画面のファイル ----

  function serveStatic(req: http.IncomingMessage, res: http.ServerResponse): void {
    let path = decodeURIComponent((req.url ?? '/').split('?')[0]);
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(publicDir, path));
    if (!file.startsWith(publicDir + sep) || !existsSync(file) || !statSync(file).isFile()) {
      sendJson(res, 404, { errcode: 'M_NOT_FOUND', error: '見つかりません' });
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache', ...SECURITY_HEADERS });
    createReadStream(file).pipe(res);
  }

  // ---- 振り分け ----

  return http.createServer((req, res) => {
    void (async () => {
      prune(Date.now());
      const method = req.method ?? 'GET';
      const url = req.url ?? '/';
      const token = bearer(req);
      try {
        const route = classify(method, url, token !== undefined);
        if (route === 'static') return serveStatic(req, res);
        if (route === 'block') throw new HttpError(403, 'M_FORBIDDEN', 'この窓口は関所では受け付けません', 'blocked');
        const body = await readBody(req);
        if (route === 'pass') return forward(req, res, body);
        if (route === 'sign') return await guarded(req, res, body, token!);
        // route === 'gate'
        if (method !== 'POST') throw new HttpError(405, 'M_UNRECOGNIZED', 'POST だけ受け付けます');
        const json = body.length ? (JSON.parse(body.toString('utf8')) as Record<string, unknown>) : {};
        const path = url.split('?')[0];
        const out =
          path === '/rata/enroll/options' ? await enrollOptions(json) :
          path === '/rata/enroll/verify' ? await enrollVerify(json) :
          path === '/rata/login/options' ? await loginOptions() :
          path === '/rata/login/verify' ? await loginVerify(json) :
          path === '/rata/device-key' ? await registerDeviceKey(json, token) :
          null;
        if (out === null) throw new HttpError(404, 'M_UNRECOGNIZED', '窓口がありません');
        sendJson(res, 200, out);
      } catch (e) {
        if (e instanceof HttpError) sendJson(res, e.status, { errcode: e.errcode, error: e.message, ...(e.rata ? { rata: e.rata } : {}) });
        else if (e instanceof SyntaxError) sendJson(res, 400, { errcode: 'M_NOT_JSON', error: 'JSON が読めません' });
        else {
          console.error(e);
          sendJson(res, 500, { errcode: 'M_UNKNOWN', error: '関所の中でエラーが起きました' });
        }
      }
    })();
  });
}

const SECURITY_HEADERS = {
  // meta の CSP では効かない frame-ancestors は、ヘッダーで送る
  'content-security-policy': "frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

/** passkey の検証は、失敗をライブラリが例外で知らせることがある。どれも「確かめられなかった」として 403 にする */
async function webauthn<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    throw new HttpError(403, 'M_FORBIDDEN', `passkey を確かめられませんでした（${e instanceof Error ? e.message : String(e)}）`, 'webauthn_failed');
  }
}

function header(req: http.IncomingMessage, name: string): string | undefined {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
}

function bearer(req: http.IncomingMessage): string | undefined {
  const m = /^Bearer\s+(.+)$/i.exec(header(req, 'authorization') ?? '');
  return m ? m[1] : undefined;
}

function readBody(req: http.IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new HttpError(413, 'M_TOO_LARGE', '大きすぎます')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  if (res.headersSent) { res.end(); return; }
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SECURITY_HEADERS });
  res.end(JSON.stringify(body));
}
