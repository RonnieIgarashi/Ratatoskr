// R-11 関所（案 A）：端末の鍵での署名
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canonicalRequest, classify, isFresh, signRequest, verifyRequest, ReplayGuard, HEADER_SIG, HEADER_TS, SIGN_ALG,
  toB64u, fromB64u,
} from '../client/src/core/signing.js';

const enc = (s: string) => new TextEncoder().encode(s);
const NOW = 1_800_000_000_000;

async function deviceKey() {
  const pair = (await crypto.subtle.generateKey(SIGN_ALG, false, ['sign', 'verify'])) as CryptoKeyPair;
  // 秘密鍵は取り出せないが、公開鍵は関所に渡すため取り出せる
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  return { pair, jwk };
}

const SEND = '/_matrix/client/v3/rooms/!r:ratatoskr.local/send/m.room.message/t1';

test('R-11 署名する文字列は、版・メソッド・パス・時刻・本文の要約を改行でつなぐ', () => {
  assert.equal(canonicalRequest('put', '/a?b=1', 5, 'h'), 'RATA1\nPUT\n/a?b=1\n5\nh');
});

test('R-11 トークン付きの書き込みは署名が要る', () => {
  assert.equal(classify('PUT', SEND, true), 'sign');
  assert.equal(classify('POST', '/_matrix/client/v3/keys/upload', true), 'sign');
  assert.equal(classify('DELETE', '/_matrix/client/v3/devices/X', true), 'sign');
});

test('R-11 読む要求とログインは署名なしで通す', () => {
  assert.equal(classify('GET', '/_matrix/client/v3/sync?timeout=30000', true), 'pass');
  assert.equal(classify('POST', '/_matrix/client/v3/login', false), 'pass');
});

test('R-01 R-11 Synapse の登録窓口・管理 API・URL にトークンを載せた書き込みは関所で止める', () => {
  assert.equal(classify('POST', '/_matrix/client/v3/register', false), 'block');
  assert.equal(classify('GET', '/_synapse/admin/v2/users', true), 'block');
  assert.equal(classify('PUT', SEND + '?access_token=abc', false), 'block');
});

test('R-11 関所の窓口と画面のファイルを見分ける', () => {
  assert.equal(classify('POST', '/rata/login/options', false), 'gate');
  assert.equal(classify('GET', '/gate.html', false), 'static');
});

test('R-11 時刻のずれは前後60秒まで', () => {
  assert.ok(isFresh(NOW - 60_000, NOW));
  assert.ok(!isFresh(NOW - 60_001, NOW));
  assert.ok(!isFresh(Number.NaN, NOW));
});

test('R-11 端末の鍵で署名した要求は通る', async () => {
  const { pair, jwk } = await deviceKey();
  const body = enc('{"msgtype":"m.text","body":"やあ"}');
  const h = await signRequest(pair.privateKey, 'PUT', SEND, body, NOW);
  assert.equal(await verifyRequest(jwk, 'PUT', SEND, body, h[HEADER_TS], h[HEADER_SIG], NOW + 1000, new ReplayGuard()), 'ok');
});

test('R-11 署名がない・古い・本文や宛先を書き換えた・別の端末の鍵は通らない', async () => {
  const { pair, jwk } = await deviceKey();
  const other = await deviceKey();
  const body = enc('{"body":"やあ"}');
  const h = await signRequest(pair.privateKey, 'PUT', SEND, body, NOW);
  const v = (j: JsonWebKey, path: string, b: Uint8Array<ArrayBuffer>, now: number, ts = h[HEADER_TS], sig = h[HEADER_SIG]) =>
    verifyRequest(j, 'PUT', path, b, ts, sig, now, new ReplayGuard());
  assert.equal(await verifyRequest(jwk, 'PUT', SEND, body, undefined, undefined, NOW, new ReplayGuard()), 'missing');
  assert.equal(await v(jwk, SEND, body, NOW + 61_000), 'stale');
  assert.equal(await v(jwk, SEND, enc('{"body":"かきかえ"}'), NOW), 'bad');
  assert.equal(await v(jwk, SEND.replace('!r', '!x'), body, NOW), 'bad');
  assert.equal(await v(other.jwk, SEND, body, NOW), 'bad');
  assert.equal(await v(jwk, SEND, body, NOW, h[HEADER_TS], 'not-a-signature'), 'bad');
});

test('R-11 同じ署名の使い回しは2回目から通らない', async () => {
  const { pair, jwk } = await deviceKey();
  const body = enc('{}');
  const h = await signRequest(pair.privateKey, 'POST', '/_matrix/client/v3/keys/upload', body, NOW);
  const guard = new ReplayGuard();
  const v = () => verifyRequest(jwk, 'POST', '/_matrix/client/v3/keys/upload', body, h[HEADER_TS], h[HEADER_SIG], NOW, guard);
  assert.equal(await v(), 'ok');
  assert.equal(await v(), 'replayed');
});

test('R-11 base64url の変換は往復で元に戻る', () => {
  const bytes = new Uint8Array([0, 1, 250, 251, 252, 253, 254, 255]);
  assert.deepEqual(fromB64u(toB64u(bytes)), bytes);
});
