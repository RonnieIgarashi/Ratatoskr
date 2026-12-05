// R-04 Friend／Linked
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { relationOf } from '../client/src/core/relations.js';

const refs = [
  { inviter: 'a', invitee: 'b' }, // a が b を紹介
  { inviter: 'c', invitee: 'a' }, // c が a を紹介（a は承諾した側）
  { inviter: 'b', invitee: 'd' }, // b が d を紹介（a と d は直接ではない）
];

test('R-04 自分が紹介リンクを送って登録した人は Friend', () => {
  assert.equal(relationOf('a', 'b', refs), 'friend');
});

test('R-04 相手からの紹介リンクを承諾した場合も Friend', () => {
  assert.equal(relationOf('a', 'c', refs), 'friend');
});

test('R-04 直接の紹介でない人は Linked（紹介の紹介でも Linked）', () => {
  assert.equal(relationOf('a', 'd', refs), 'linked');
});

test('R-04 見る人ごとに決まる（d から見ると b は Friend、a は Linked）', () => {
  assert.equal(relationOf('d', 'b', refs), 'friend');
  assert.equal(relationOf('d', 'a', refs), 'linked');
});

test('R-04 管理者との接点は判定に入らない', () => {
  // 管理者 admin が全員を招待した記録があっても、a と d の関係は変わらない
  const withAdmin = [...refs, { inviter: 'admin', invitee: 'a' }, { inviter: 'admin', invitee: 'd' }];
  assert.equal(relationOf('a', 'd', withAdmin), 'linked');
});

test('自分自身は self', () => {
  assert.equal(relationOf('a', 'a', refs), 'self');
});
