// R-05 / R-06 / R-07 保持と削除
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ANONYMOUS_TTL_MS,
  DELETE_CONFIRM_MESSAGE,
  autoDeleteAt,
  decideDelete,
  isExpired,
  remainingLabel,
} from '../client/src/core/retention.js';

const room = { startedAt: 1_000_000, members: ['a', 'b'] };

test('R-06 匿名スペースは始めてから 48 時間で消える', () => {
  assert.equal(ANONYMOUS_TTL_MS, 48 * 3600 * 1000);
  assert.equal(autoDeleteAt('anonymous', room), room.startedAt + ANONYMOUS_TTL_MS);
  assert.equal(isExpired('anonymous', room, room.startedAt + ANONYMOUS_TTL_MS - 1), false);
  assert.equal(isExpired('anonymous', room, room.startedAt + ANONYMOUS_TTL_MS), true);
});

test('R-05 非匿名スペースには自動削除がない', () => {
  assert.equal(autoDeleteAt('kept', room), null);
  assert.equal(isExpired('kept', room, room.startedAt + 10 * ANONYMOUS_TTL_MS), false);
  assert.equal(remainingLabel('kept', room, room.startedAt), null);
});

test('R-06 残り時間の表示', () => {
  assert.equal(remainingLabel('anonymous', room, room.startedAt + 3_600_000 + 60_000 * 5), '残り 46時間55分');
  assert.equal(remainingLabel('anonymous', room, room.startedAt + 2 * ANONYMOUS_TTL_MS), '残り 0時間0分');
});

test('R-05 参加者が確認に同意したら全員分を消す', () => {
  assert.deepEqual(decideDelete('a', room, true), { ok: true, scope: 'all-participants' });
});

test('R-05 確認に同意しなければ消さない', () => {
  assert.deepEqual(decideDelete('a', room, false), { ok: false, reason: 'not-confirmed' });
});

test('R-05 参加者でない人は消せない', () => {
  assert.deepEqual(decideDelete('x', room, true), { ok: false, reason: 'not-a-member' });
});

test('R-06 匿名スペースでも同じ手動削除ができる', () => {
  // 削除の判定は保持モードによらない
  assert.equal(decideDelete('b', room, true).ok, true);
});

test('R-07 確認画面で「全員の履歴が消える」ことを伝える', () => {
  assert.match(DELETE_CONFIRM_MESSAGE, /全員/);
  assert.match(DELETE_CONFIRM_MESSAGE, /元に戻せません/);
});
