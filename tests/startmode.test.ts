// 画面を開いたとき、何を出すか
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startMode } from '../client/src/core/startmode.js';

test('PM-20261209-2 サーバーにつながらないときは、デモではなく「つながらない」を出す', () => {
  assert.equal(startMode(false, null), 'offline');
  assert.equal(startMode(false, 502), 'offline');
});

test('Matrix の窓口がない配り方（npm run serve）と ?demo はデモ、窓口があればログイン', () => {
  assert.equal(startMode(false, 404), 'demo');
  assert.equal(startMode(true, null), 'demo');
  assert.equal(startMode(false, 200), 'matrix');
});
