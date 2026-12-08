import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signingFetch } from '../client/src/core/signedfetch.js';
import { ReplayGuard, SIGN_ALG, verifyRequest } from '../client/src/core/signing.js';

const ORIGIN = 'http://localhost:5822';

async function setup() {
  const key = (await crypto.subtle.generateKey(SIGN_ALG, false, ['sign', 'verify'])) as CryptoKeyPair;
  const jwk = await crypto.subtle.exportKey('jwk', key.publicKey);
  const calls: { url: string; init: RequestInit }[] = [];
  const base = (async (url: string | URL, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    return new Response('{}');
  }) as typeof fetch;
  return { jwk, calls, fetchFn: signingFetch(key.privateKey, base) };
}

const verify = (jwk: JsonWebKey, method: string, path: string, init: RequestInit) => {
  const h = new Headers(init.headers);
  const body = new Uint8Array((init.body as Uint8Array<ArrayBuffer> | undefined) ?? new Uint8Array());
  return verifyRequest(jwk, method, path, body, h.get('x-rata-ts') ?? undefined, h.get('x-rata-sig') ?? undefined, Date.now(), new ReplayGuard());
};

test('R-11 SDK のトークン付きの書き込みには、関所が確かめられる署名が付く', async () => {
  const { jwk, calls, fetchFn } = await setup();
  const path = '/_matrix/client/v3/rooms/!a%3Ax/send/m.room.encrypted/m1?x=1';
  await fetchFn(new URL(ORIGIN + path), { method: 'PUT', headers: { Authorization: 'Bearer t' }, body: '{"body":"こんにちは"}' });
  assert.equal(await verify(jwk, 'PUT', path, calls[0].init), 'ok');
});

test('R-11 本文のない書き込みにも署名が付く', async () => {
  const { jwk, calls, fetchFn } = await setup();
  const path = '/_matrix/client/v3/logout';
  await fetchFn(ORIGIN + path, { method: 'POST', headers: { Authorization: 'Bearer t' } });
  assert.equal(await verify(jwk, 'POST', path, calls[0].init), 'ok');
});

test('R-11 読む要求と、トークンのないログインには署名を付けない', async () => {
  const { calls, fetchFn } = await setup();
  await fetchFn(ORIGIN + '/_matrix/client/v3/sync', { headers: { Authorization: 'Bearer t' } });
  await fetchFn(ORIGIN + '/_matrix/client/v3/login', { method: 'POST', body: '{}' });
  for (const c of calls) assert.equal(new Headers(c.init.headers).get('x-rata-sig'), null);
});

test('R-11 本文の形が分からない書き込みは、署名できないので送らない', async () => {
  const { calls, fetchFn } = await setup();
  await assert.rejects(fetchFn(ORIGIN + '/_matrix/media/v3/upload', { method: 'POST', headers: { Authorization: 'Bearer t' }, body: new FormData() }));
  assert.equal(calls.length, 0);
});
