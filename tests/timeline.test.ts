import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UNDECRYPTABLE, toMessage, type TimelineEvent } from '../client/src/core/timeline.js';

const ev = (over: Partial<TimelineEvent>): TimelineEvent => ({
  id: '$1', sender: '@a:x', sentAt: 1, type: 'm.room.message', body: 'やあ', failed: false, ...over,
});

test('R-03 復号できたメッセージは本文を表示する', () => {
  assert.deepEqual(toMessage('!r', ev({})), { id: '$1', roomId: '!r', sender: '@a:x', body: 'やあ', sentAt: 1 });
});

test('R-03 復号できないメッセージは、中身の代わりに読めないことを伝える', () => {
  assert.equal(toMessage('!r', ev({ type: 'm.room.encrypted', body: undefined, failed: true }))?.body, UNDECRYPTABLE);
});

test('R-03 メッセージではない出来事と、中身が消されたメッセージは表示しない', () => {
  assert.equal(toMessage('!r', ev({ type: 'm.room.member' })), null);
  assert.equal(toMessage('!r', ev({ body: undefined })), null);
});
