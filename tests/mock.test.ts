// デモ用の窓口が要件どおりに振る舞うこと（R-06 期限切れのチャットは出さない、R-05 削除）
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ANONYMOUS_TTL_MS } from '../client/src/core/retention.js';
import { MockGateway } from '../client/src/gateway/mock.js';

test('R-06 匿名スペースの期限切れチャットは一覧に出ない', () => {
  let now = Date.now();
  const gw = new MockGateway(() => now);
  assert.equal(gw.rooms('sp-secret').length, 1);
  now += ANONYMOUS_TTL_MS;
  assert.equal(gw.rooms('sp-secret').length, 0);
});

test('R-05 削除すると、そのチャットの履歴が全員分なくなる', () => {
  const gw = new MockGateway();
  assert.ok(gw.messages('rm-general').length > 0);
  gw.deleteRoomHistory('rm-general');
  assert.equal(gw.messages('rm-general').length, 0);
  assert.ok(gw.messages('rm-cooking').length > 0, 'ほかのチャットは消えない');
});
