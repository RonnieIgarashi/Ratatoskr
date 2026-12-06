// 紹介リンクでの新規登録（R-01・R-04・R-18・D-10）の判定。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  INVITE_TTL_MS, MAX_PENDING_PER_INVITER, canInvite, inviteUsable, registrationMac, usernameProblem,
} from '../client/src/core/invite.js';

test('R-01 ユーザー名は小文字・数字・._- の3〜20文字', () => {
  for (const ok of ['sho', 'yuki_2', 'a.b-c', 'abcdefghijklmnopqrst']) assert.equal(usernameProblem(ok), null, ok);
  for (const ng of ['', 'ab', 'Sho', 'しょう', 'a b', 'abcdefghijklmnopqrstu', 'a/b', 'a:b', '@sho']) {
    assert.notEqual(usernameProblem(ng), null, ng);
  }
});

test('R-01 管理用・紛らわしい名前は使えない', () => {
  for (const ng of ['admin', 'rata-admin', 'root', 'ratatoskr', 'system', 'support', 'bot', 'moderator']) {
    assert.notEqual(usernameProblem(ng), null, ng);
  }
});

test('R-01 紹介リンクは期限内で、新規登録用のものだけ使える', () => {
  const now = 1_000_000;
  assert.equal(inviteUsable({ kind: 'new', inviter: 'ronnie', expiresAt: now + 1 }, now, 'new'), true);
  assert.equal(inviteUsable({ kind: 'new', inviter: 'ronnie', expiresAt: now - 1 }, now, 'new'), false);
  assert.equal(inviteUsable(undefined, now, 'new'), false);
  // passkey 追加用の登録コード（既存ユーザー）は新規登録に使えない。逆も同じ
  assert.equal(inviteUsable({ username: 'ronnie', expiresAt: now + 1 }, now, 'new'), false);
  assert.equal(inviteUsable({ kind: 'new', inviter: 'ronnie', expiresAt: now + 1 }, now, 'enroll'), false);
  assert.equal(inviteUsable({ username: 'ronnie', expiresAt: now + 1 }, now, 'enroll'), true);
});

test('R-01 紹介リンクの期限は72時間', () => {
  assert.equal(INVITE_TTL_MS, 72 * 60 * 60_000);
});

test('R-18 人数は登録済みと未使用の紹介リンクを合わせて上限まで', () => {
  const base = { users: 18, pendingTotal: 1, pendingByInviter: 0, max: 20 };
  assert.equal(canInvite(base), 'ok');
  assert.equal(canInvite({ ...base, pendingTotal: 2 }), 'full');
  assert.equal(canInvite({ ...base, users: 20, pendingTotal: 0 }), 'full');
  // 上限は設定で増やせる
  assert.equal(canInvite({ ...base, users: 20, pendingTotal: 0, max: 30 }), 'ok');
});

test('R-01 1人が同時に持てる未使用の紹介リンクは3つまで', () => {
  assert.equal(MAX_PENDING_PER_INVITER, 3);
  assert.equal(canInvite({ users: 2, pendingTotal: 3, pendingByInviter: 3, max: 20 }), 'too_many_pending');
  assert.equal(canInvite({ users: 2, pendingTotal: 2, pendingByInviter: 2, max: 20 }), 'ok');
});

test('R-01 Synapse の管理者用登録 API の署名（HMAC-SHA1）を正しく組み立てる', async () => {
  // Synapse の仕様：HMAC-SHA1(secret, nonce \0 user \0 password \0 "notadmin")
  const mac = await registrationMac('secret', 'nonce', 'sho', 'pw', false);
  const { createHmac } = await import('node:crypto');
  const expected = createHmac('sha1', 'secret').update('nonce\0sho\0pw\0notadmin').digest('hex');
  assert.equal(mac, expected);
});
