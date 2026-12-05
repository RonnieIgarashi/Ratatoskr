// R-08 非人間マーク / R-13 Bot がいることの表示
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { badgeFor, botsInRoom } from '../client/src/core/sender.js';
import type { Account } from '../client/src/core/types.js';

test('R-08 Bot アカウントの吹き出しには非人間マークが付く', () => {
  assert.equal(badgeFor({ kind: 'bot' }), 'nonhuman');
});

test('R-08 人のアカウントには付かない', () => {
  assert.equal(badgeFor({ kind: 'human' }), null);
});

test('R-08 マークは種類だけで決まり、外す手段（引数）がない', () => {
  // 送信側や本文から指定を受け取れない形になっていること（引数は送信者だけ）
  assert.equal(badgeFor.length, 1);
});

test('R-13 チャットに参加している Bot を漏れなく挙げる', () => {
  const accounts = new Map<string, Pick<Account, 'kind'>>([
    ['h1', { kind: 'human' }],
    ['b1', { kind: 'bot' }],
    ['b2', { kind: 'bot' }],
  ]);
  assert.deepEqual(botsInRoom(['h1', 'b1', 'b2'], accounts), ['b1', 'b2']);
  assert.deepEqual(botsInRoom(['h1'], accounts), []);
});
