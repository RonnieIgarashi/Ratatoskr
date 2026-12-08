// 関所の通しテスト（R-11・D-08）。動いている Synapse（server/ の docker compose）を相手に、関所をこのプロセスの中で立てて確かめる。
// 使い方：npm run gate:e2e（Synapse を先に起動しておく）
// - testuser に仮の passkey を登録して試し、終わったら関所の記録から消す
// - 署名つきで1通だけ testuser の部屋に送る（本文は「関所の自動テスト」）
// - 紹介リンクで e2e- で始まるユーザーを新しく作り、最後に管理者の権限で停止して関所の記録から消す（R-01・D-10）
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createClient } from 'matrix-js-sdk';
import { backupState, newRecoveryKey, restoreBackup, secretKeyHolder, setupBackup } from '../../../client/src/gateway/backup.js';
import { signingFetch } from '../../../client/src/core/signedfetch.js';
import { SIGN_ALG, signRequest, HEADER_TS, HEADER_SIG } from '../../../client/src/core/signing.js';
import { loadConfig } from '../src/config.js';
import { createGate } from '../src/gate.js';
import { Store, hashCode, deviceKeyId } from '../src/store.js';
import { SoftAuthenticator } from './softauth.js';

process.env.RATA_GATE_PORT = '5823';
const cfg = loadConfig();
const store = new Store(cfg.dataFile);
const server = createGate(cfg);
await new Promise<void>((r) => server.listen(cfg.port, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

let failed = 0;
function check(name: string, cond: boolean, detail = ''): void {
  console.log(`${cond ? 'OK  ' : 'NG  '} ${name}${detail ? `（${detail}）` : ''}`);
  if (!cond) failed += 1;
}

async function call(method: string, path: string, opt: { body?: unknown; raw?: Uint8Array<ArrayBuffer>; token?: string; headers?: Record<string, string> } = {}) {
  const body = opt.raw ?? (opt.body !== undefined ? new TextEncoder().encode(JSON.stringify(opt.body)) : undefined);
  const r = await fetch(base + path, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(opt.token ? { authorization: `Bearer ${opt.token}` } : {}), ...opt.headers },
    body,
  });
  const text = await r.text();
  let json: Record<string, unknown> = {};
  try { json = JSON.parse(text) as Record<string, unknown>; } catch { /* JSON 以外 */ }
  return { status: r.status, json };
}

async function until(cond: () => boolean, ms = 15_000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('待っても状態が変わりません');
    await new Promise((r) => setTimeout(r, 100));
  }
}

// Synapse のログインには回数制限がある。制限は緩めず、言われた時間だけ待ってやり直す
async function matrixLogin(body: () => Promise<Record<string, unknown>>) {
  for (let i = 0; ; i += 1) {
    const r = await call('POST', '/_matrix/client/v3/login', { body: await body() });
    if (r.status !== 429 || i >= 5) return r;
    const wait = Number(r.json.retry_after_ms ?? 60_000) + 1000;
    console.log(`回数制限のため ${Math.ceil(wait / 1000)} 秒待ちます`);
    await new Promise((done) => setTimeout(done, wait));
  }
}

const auth = new SoftAuthenticator(cfg.origin, cfg.rpId);
const tokens: string[] = [];
const newUser = 'e2e-' + Math.random().toString(36).slice(2, 8);
let newUserCreated = false;
const credentials = readFileSync(join(cfg.root, 'server', 'data', 'initial-credentials.txt'), 'utf8').split('\n');
const passwordOf = (user: string) => credentials.find((l) => l.startsWith(`@${user}:`))?.split('パスワード: ')[1]?.trim();
try {
  // 1. 登録コード → passkey の登録
  const code = 'e2e-' + Math.random().toString(36).slice(2);
  store.update((d) => { d.invites[hashCode(code)] = { username: 'testuser', expiresAt: Date.now() + 60_000 }; });
  const eo = await call('POST', '/rata/enroll/options', { body: { code } });
  check('登録コードで passkey 登録の準備ができる', eo.status === 200);
  const ev = await call('POST', '/rata/enroll/verify', { body: { code, response: auth.create(eo.json as never) } });
  check('passkey を登録できる', ev.status === 200, JSON.stringify(ev.json));
  const reuse = await call('POST', '/rata/enroll/options', { body: { code } });
  check('登録コードは1回限り', reuse.status === 403);

  // 2. passkey でログイン → JWT と券
  const lo = await call('POST', '/rata/login/options', { body: {} });
  const lv = await call('POST', '/rata/login/verify', { body: { response: auth.get(lo.json as never) } });
  check('passkey でログインすると JWT と券が出る', lv.status === 200 && typeof lv.json.jwt === 'string' && typeof lv.json.ticket === 'string');
  const replayLogin = await call('POST', '/rata/login/verify', { body: { response: auth.get(lo.json as never) } });
  check('同じ challenge でのログインは2回目から通らない', replayLogin.status === 403);

  // 3. 関所を通して Synapse に JWT でログイン
  let first: Record<string, unknown> | undefined = lv.json;
  let firstTicket: unknown;
  const ml = await matrixLogin(async () => {
    if (!first) {
      const o = await call('POST', '/rata/login/options', { body: {} });
      first = (await call('POST', '/rata/login/verify', { body: { response: auth.get(o.json as never) } })).json;
    }
    const { jwt, ticket } = first;
    first = undefined;
    firstTicket = ticket;
    return { type: 'org.matrix.login.jwt', token: jwt, initial_device_display_name: 'gate e2e' };
  });
  check('関所を通して Synapse に JWT でログインできる', ml.status === 200, String(ml.json.device_id ?? ml.json.error));
  const token = String(ml.json.access_token);
  const deviceId = String(ml.json.device_id);
  const userId = String(ml.json.user_id);
  tokens.push(token);

  // 4. 端末の鍵の登録前は書き込めない
  const rooms = await call('GET', '/_matrix/client/v3/joined_rooms', { token });
  check('読む要求は署名なしで通る', rooms.status === 200);
  const roomId = (rooms.json.joined_rooms as string[] | undefined)?.[0];
  check('testuser が部屋に参加している', !!roomId);
  const sendPath = (txn: string) => `/_matrix/client/v3/rooms/${encodeURIComponent(roomId!)}/send/m.room.message/${txn}`;
  const msg = new TextEncoder().encode(JSON.stringify({ msgtype: 'm.text', body: '（関所の自動テスト）署名つきで送りました' }));
  const before = await call('PUT', sendPath('e2e-before'), { raw: msg, token });
  check('端末の鍵を登録する前は書き込めない', before.status === 403 && before.json.rata === 'device_not_enrolled', String(before.json.rata));

  // 5. 端末の鍵を登録
  const key = (await crypto.subtle.generateKey(SIGN_ALG, false, ['sign', 'verify'])) as CryptoKeyPair;
  const publicKeyJwk = await crypto.subtle.exportKey('jwk', key.publicKey);
  const dk = await call('POST', '/rata/device-key', { body: { ticket: firstTicket, publicKeyJwk }, token });
  check('券を使って端末の鍵を登録できる', dk.status === 200, JSON.stringify(dk.json));
  const dk2 = await call('POST', '/rata/device-key', { body: { ticket: firstTicket, publicKeyJwk }, token });
  check('券は1回限り', dk2.status === 403);
  const withD = await call('POST', '/rata/device-key', { body: { ticket: 'x', publicKeyJwk: { ...publicKeyJwk, d: 'secret' } }, token });
  check('秘密鍵を含む鍵は受け付けない', withD.status === 403 || withD.status === 400);

  // 6. 署名つきは通り、それ以外は止まる
  const p1 = sendPath('e2e-' + Date.now());
  const h1 = await signRequest(key.privateKey, 'PUT', p1, msg, Date.now());
  const ok = await call('PUT', p1, { raw: msg, token, headers: h1 });
  check('署名つきの送信は Synapse に届く', ok.status === 200 && typeof ok.json.event_id === 'string', String(ok.json.event_id ?? ok.json.error));
  const again = await call('PUT', p1, { raw: msg, token, headers: h1 });
  check('同じ署名の使い回しは止まる', again.status === 403 && again.json.rata === 'signature_replayed', String(again.json.rata));
  const p2 = sendPath('e2e-unsigned');
  const unsigned = await call('PUT', p2, { raw: msg, token });
  check('署名なしの送信は止まる', unsigned.status === 403 && unsigned.json.rata === 'signature_missing', String(unsigned.json.rata));
  const p3 = sendPath('e2e-tampered');
  const h3 = await signRequest(key.privateKey, 'PUT', p3, msg, Date.now());
  const tampered = await call('PUT', p3, { raw: new TextEncoder().encode('{"msgtype":"m.text","body":"書き換え"}'), token, headers: h3 });
  check('本文を書き換えた送信は止まる', tampered.status === 403 && tampered.json.rata === 'signature_bad', String(tampered.json.rata));
  const p4 = sendPath('e2e-stale');
  const h4 = await signRequest(key.privateKey, 'PUT', p4, msg, Date.now() - 120_000);
  const stale = await call('PUT', p4, { raw: msg, token, headers: h4 });
  check('古い署名は止まる', stale.status === 403 && stale.json.rata === 'signature_stale', String(stale.json.rata));
  const thief = (await crypto.subtle.generateKey(SIGN_ALG, false, ['sign', 'verify'])) as CryptoKeyPair;
  const p5 = sendPath('e2e-thief');
  const h5 = await signRequest(thief.privateKey, 'PUT', p5, msg, Date.now());
  const stolen = await call('PUT', p5, { raw: msg, token, headers: { [HEADER_TS]: h5[HEADER_TS], [HEADER_SIG]: h5[HEADER_SIG] } });
  check('トークンを盗んでも、別の鍵での署名は止まる', stolen.status === 403 && stolen.json.rata === 'signature_bad', String(stolen.json.rata));

  // 7. パスワードでログインした端末（鍵の登録なし）は書き込めない（D-05 の仮パスワードが残っていても R-11 は守られる）
  const pw = passwordOf('testuser');
  if (pw) {
    const pl = await call('POST', '/_matrix/client/v3/login', { body: { type: 'm.login.password', identifier: { type: 'm.id.user', user: 'testuser' }, password: pw } });
    if (pl.status === 200) {
      tokens.push(String(pl.json.access_token));
      const pwSend = await call('PUT', sendPath('e2e-pw'), { raw: msg, token: String(pl.json.access_token) });
      check('パスワードでログインした端末は、鍵がないので書き込めない', pwSend.status === 403 && pwSend.json.rata === 'device_not_enrolled', String(pwSend.json.rata));
    } else console.log(`SKIP パスワードでのログイン（${pl.status}。回数制限なら時間をおいて）`);
  }

  // 8. 関所では受け付けない窓口
  check('Synapse の登録窓口は止まる', (await call('POST', '/_matrix/client/v3/register', { body: {} })).status === 403);
  check('管理 API は止まる', (await call('GET', '/_synapse/admin/v1/server_version', { token })).status === 403);
  check('画面のファイルを配る', (await fetch(base + '/gate.html')).status === 200);
  check('画面の外のファイルは配らない', (await fetch(base + '/..%2F..%2Fserver%2F.env')).status === 404);

  // 9. 紹介リンクで新しい人を招く（R-01・R-04・D-10）
  const unsignedInvite = await call('POST', '/rata/invite', { body: {}, token });
  check('紹介リンクは署名なしでは作れない', unsignedInvite.status === 403 && unsignedInvite.json.rata === 'signature_missing', String(unsignedInvite.json.rata));
  const ib = new TextEncoder().encode('{}');
  const inv = await call('POST', '/rata/invite', { raw: ib, token, headers: await signRequest(key.privateKey, 'POST', '/rata/invite', ib, Date.now()) });
  const joinCode = String(inv.json.url ?? '').split('#join=')[1] ?? '';
  check('ログイン中の人は、署名つきで紹介リンクを作れる', inv.status === 200 && joinCode.length > 20, JSON.stringify(inv.json));
  const badName = await call('POST', '/rata/join/options', { body: { code: joinCode, username: 'Sho' } });
  check('大文字を含むユーザー名は使えない', badName.status === 400 && badName.json.rata === 'username_invalid', String(badName.json.rata));
  const reserved = await call('POST', '/rata/join/options', { body: { code: joinCode, username: 'admin' } });
  check('管理用の名前は使えない', reserved.status === 400, String(reserved.json.rata));
  const taken = await call('POST', '/rata/join/options', { body: { code: joinCode, username: 'testuser' } });
  check('使われている名前は使えない', taken.status === 409 && taken.json.rata === 'username_taken', String(taken.json.rata));
  const fakeCode = await call('POST', '/rata/join/options', { body: { code: 'nope', username: newUser } });
  check('でたらめな紹介コードでは参加できない', fakeCode.status === 403 && fakeCode.json.rata === 'invite_invalid', String(fakeCode.json.rata));
  const friend = new SoftAuthenticator(cfg.origin, cfg.rpId);
  const jo = await call('POST', '/rata/join/options', { body: { code: joinCode, username: newUser } });
  check('紹介リンクとユーザー名で passkey 作成の準備ができる', jo.status === 200, jo.status === 200 ? '' : JSON.stringify(jo.json));
  const jv = await call('POST', '/rata/join/verify', { body: { code: joinCode, username: newUser, response: friend.create(jo.json as never) } });
  newUserCreated = jv.status === 200;
  check('passkey を作って参加すると、Synapse にアカウントができる', jv.status === 200 && jv.json.userId === `@${newUser}:${cfg.serverName}`, JSON.stringify(jv.json));
  check('紹介した人と招かれた人の記録が残る（Friend）', store.read().referrals.some((r) => r.inviter === 'testuser' && r.invitee === newUser));
  const joinAgain = await call('POST', '/rata/join/options', { body: { code: joinCode, username: newUser + 'x' } });
  check('紹介リンクは1回限り', joinAgain.status === 403 && joinAgain.json.rata === 'invite_invalid', String(joinAgain.json.rata));
  const flo = await call('POST', '/rata/login/options', { body: {} });
  const flv = await call('POST', '/rata/login/verify', { body: { response: friend.get(flo.json as never) } });
  check('招かれた人は passkey でログインできる', flv.status === 200 && flv.json.userId === `@${newUser}:${cfg.serverName}`, String(flv.json.userId ?? flv.json.error));
  let friendTicket = flv.json.ticket;
  let friendJwt = flv.json.jwt;
  const fml = await matrixLogin(async () => {
    if (!friendJwt) {
      const o = await call('POST', '/rata/login/options', { body: {} });
      const v = await call('POST', '/rata/login/verify', { body: { response: friend.get(o.json as never) } });
      friendJwt = v.json.jwt;
      friendTicket = v.json.ticket;
    }
    const token = friendJwt;
    friendJwt = undefined;
    return { type: 'org.matrix.login.jwt', token, initial_device_display_name: 'gate e2e friend' };
  });
  check('招かれた人は JWT で Synapse にログインできる', fml.status === 200, String(fml.json.user_id ?? fml.json.error));
  if (fml.status === 200) tokens.push(String(fml.json.access_token));

  // 画面と同じ作り：Matrix の SDK に署名つきの fetch を差し込み、暗号化した部屋に送る（R-03・R-11・D-07）
  const rejected: string[] = [];
  const signed = signingFetch(key.privateKey, async (u, i) => {
    const r = await fetch(u, i);
    if (r.status === 403) rejected.push(`${i?.method} ${new URL(String(u)).pathname}`);
    return r;
  });
  const client = createClient({ baseUrl: base, accessToken: token, userId, deviceId, fetchFn: signed });
  try {
    await client.initRustCrypto({ useIndexedDB: false });
    await client.startClient({ initialSyncLimit: 5 });
    await until(() => ['PREPARED', 'SYNCING'].includes(client.getSyncState() ?? ''));
    const { room_id } = await client.createRoom({
      name: '自動テスト（暗号化）',
      initial_state: [{ type: 'm.room.encryption', state_key: '', content: { algorithm: 'm.megolm.v1.aes-sha2' } }],
    });
    await until(() => !!client.getRoom(room_id)?.hasEncryptionStateEvent());
    const sent = await client.sendTextMessage(room_id, '（SDK の自動テスト）暗号化して送りました');
    const raw = await call('GET', `/_matrix/client/v3/rooms/${encodeURIComponent(room_id)}/event/${encodeURIComponent(sent.event_id)}`, { token });
    check('SDK の送信は、署名つきで関所を通り、サーバーには暗号文だけが届く', raw.json.type === 'm.room.encrypted' && !JSON.stringify(raw.json).includes('暗号化して送りました'), String(raw.json.type));
    await client.leave(room_id);
    await client.forget(room_id);
    check('SDK が内部で出す書き込みも、すべて署名で通る', rejected.length === 0, rejected.join(' / '));
  } catch (e) {
    check('SDK で暗号化して送れる', false, `${String(e)} ${rejected.join(' / ')}`);
  } finally {
    client.stopClient();
  }

  // 鍵のバックアップと復元（R-20）。招かれた人（鍵のまだないアカウント）の端末2台で確かめる
  if (fml.status === 200) {
    const clients: ReturnType<typeof createClient>[] = [];
    // 端末の鍵を登録して、画面と同じ作りの SDK を立てる
    const device = async (ticket: unknown, login: Record<string, unknown>) => {
      const k = (await crypto.subtle.generateKey(SIGN_ALG, false, ['sign', 'verify'])) as CryptoKeyPair;
      await call('POST', '/rata/device-key', { body: { ticket, publicKeyJwk: await crypto.subtle.exportKey('jwk', k.publicKey) }, token: String(login.access_token) });
      const holder = secretKeyHolder();
      const c = createClient({
        baseUrl: base, accessToken: String(login.access_token), userId: String(login.user_id), deviceId: String(login.device_id),
        fetchFn: signingFetch(k.privateKey, fetch), cryptoCallbacks: holder.callbacks,
      });
      clients.push(c);
      await c.initRustCrypto({ useIndexedDB: false });
      await c.startClient({ initialSyncLimit: 10 });
      await until(() => ['PREPARED', 'SYNCING'].includes(c.getSyncState() ?? ''));
      return { c, holder };
    };
    try {
      const one = await device(friendTicket, fml.json);
      check('バックアップのないアカウントでは、設定をすすめる', (await backupState(one.c)) === 'setup');
      // Element のように、署名の鍵だけを作って回復キーを作らない状態にする（PM-20261209-1）
      await one.c.getCrypto()!.bootstrapCrossSigning({ authUploadDeviceSigningKeys: async (send) => { await send(null); } });
      let ticket: unknown;
      const l = await matrixLogin(async () => {
        // JWT と券は期限が短いので、待ったあとは取り直す
        const o = await call('POST', '/rata/login/options', { body: {} });
        const v = await call('POST', '/rata/login/verify', { body: { response: friend.get(o.json as never) } });
        ticket = v.json.ticket;
        return { type: 'org.matrix.login.jwt', token: v.json.jwt, initial_device_display_name: 'gate e2e friend 2' };
      });
      check('2台目の端末でログインできる', l.status === 200, String(l.json.error ?? ''));
      if (l.status === 200) {
        tokens.push(String(l.json.access_token));
        const two = await device(ticket, l.json);
        check('PM-20261209-1 署名の鍵がほかの端末にだけあると、ここでは設定させない', (await backupState(two.c)) === 'elsewhere');
        const recovery = await newRecoveryKey(one.c);
        await setupBackup(one.c, one.holder, recovery);
        const { room_id } = await one.c.createRoom({
          initial_state: [{ type: 'm.room.encryption', state_key: '', content: { algorithm: 'm.megolm.v1.aes-sha2' } }],
        });
        await until(() => !!one.c.getRoom(room_id)?.hasEncryptionStateEvent());
        const sent = await one.c.sendTextMessage(room_id, '復元できるかのテスト');
        let uploaded = 0;
        for (let i = 0; i < 60 && uploaded === 0; i += 1) {
          await new Promise((r) => setTimeout(r, 500));
          uploaded = Number((await call('GET', '/_matrix/client/v3/room_keys/version', { token: String(fml.json.access_token) })).json.count ?? 0);
        }
        check('回復キーで設定すると、部屋の鍵がサーバーにバックアップされる', uploaded > 0 && (await backupState(one.c)) === 'ready', `${uploaded} 件`);
        one.c.stopClient();
        await until(() => !!two.c.getAccountData('m.secret_storage.default_key' as never));
        check('回復キーができると、2台目の端末では復元をすすめる', (await backupState(two.c)) === 'restore');
        const refused = await restoreBackup(two.c, two.holder, 'EsTa wrong key').then(() => false, () => true);
        check('違う回復キーは受け付けない', refused);
        const imported = await restoreBackup(two.c, two.holder, recovery.encodedPrivateKey!);
        await until(() => two.c.getRoom(room_id)?.findEventById(sent.event_id!)?.getContent().body === '復元できるかのテスト');
        check('正しい回復キーで、過去のメッセージが読めるようになる（R-20・PM-20261208-1）', imported > 0 && (await backupState(two.c)) === 'ready', `${imported} 件`);
      }
    } catch (e) {
      check('鍵のバックアップと復元ができる', false, String(e));
    } finally {
      for (const c of clients) c.stopClient();
    }
  }

  // 後片付けのために、署名つきでログアウト
  const lp = '/_matrix/client/v3/logout';
  const lh = await signRequest(key.privateKey, 'POST', lp, new Uint8Array(new ArrayBuffer(0)), Date.now());
  const out = await call('POST', lp, { token, headers: lh });
  check('署名つきでログアウトできる', out.status === 200);
  if (out.status === 200) tokens.splice(tokens.indexOf(token), 1);
  store.update((d) => { delete d.deviceKeys[deviceKeyId(userId, deviceId)]; });
} finally {
  // テストで足した passkey と端末を消す
  store.update((d) => {
    const u = d.users.testuser;
    if (u) u.credentials = u.credentials.filter((c) => c.id !== auth.credentialId);
    delete d.users[newUser];
    d.referrals = d.referrals.filter((r) => r.invitee !== newUser);
    for (const [h, i] of Object.entries(d.invites)) if (i.inviter === 'testuser') delete d.invites[h];
  });
  // 紹介リンクで作ったユーザーは、管理者の権限で停止する（Synapse ではユーザーを消せないため）
  if (newUserCreated) {
    const apw = passwordOf('rata-admin');
    const al = apw ? await fetch(`${cfg.synapse}/_matrix/client/v3/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'm.login.password', identifier: { type: 'm.id.user', user: 'rata-admin' }, password: apw }),
    }) : null;
    if (al?.ok) {
      const adminToken = ((await al.json()) as { access_token: string }).access_token;
      const dr = await fetch(`${cfg.synapse}/_synapse/admin/v1/deactivate/${encodeURIComponent(`@${newUser}:${cfg.serverName}`)}`, {
        method: 'POST', headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' }, body: JSON.stringify({ erase: true }),
      });
      console.log(dr.ok ? `後片付け：@${newUser} を停止しました` : `後片付け：@${newUser} を停止できませんでした（${dr.status}）`);
      tokens.push(adminToken);
    } else console.log(`後片付け：管理者でログインできず、@${newUser} が残っています（${al?.status ?? 'パスワードなし'}）`);
  }
  for (const t of tokens) await fetch(`${cfg.synapse}/_matrix/client/v3/logout`, { method: 'POST', headers: { authorization: `Bearer ${t}` } });
  server.close();
}
console.log(failed === 0 ? '\n関所の通しテスト：すべて OK' : `\n関所の通しテスト：${failed} 件 NG`);
process.exit(failed === 0 ? 0 : 1);
