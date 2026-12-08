// R-14 Enter の扱い
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keyAction, parseSendKey, type KeyInput } from '../client/src/core/compose.js';

const key = (over: Partial<KeyInput> = {}): KeyInput => ({
  key: 'Enter', shiftKey: false, ctrlKey: false, metaKey: false, isComposing: false, ...over,
});

test('R-14 変換確定の Enter では送信しない（isComposing）', () => {
  assert.equal(keyAction(key({ isComposing: true }), 'enter'), 'default');
  assert.equal(keyAction(key({ isComposing: true, ctrlKey: true }), 'ctrl-enter'), 'default');
});

test('R-14 古い Safari の変換中（keyCode 229）でも送信しない', () => {
  assert.equal(keyAction(key({ keyCode: 229 }), 'enter'), 'default');
});

test('R-14 Enter 送信の設定：Enter で送信、Shift+Enter で改行', () => {
  assert.equal(keyAction(key(), 'enter'), 'send');
  assert.equal(keyAction(key({ shiftKey: true }), 'enter'), 'newline');
});

test('R-14 Ctrl+Enter 送信の設定：Enter で改行、Ctrl+Enter で送信', () => {
  assert.equal(keyAction(key(), 'ctrl-enter'), 'newline');
  assert.equal(keyAction(key({ ctrlKey: true }), 'ctrl-enter'), 'send');
  assert.equal(keyAction(key({ metaKey: true }), 'ctrl-enter'), 'send');
});

test('R-14 Shift+Enter 送信の設定：Enter で改行、Shift+Enter で送信', () => {
  assert.equal(keyAction(key(), 'shift-enter'), 'newline');
  assert.equal(keyAction(key({ shiftKey: true }), 'shift-enter'), 'send');
  assert.equal(keyAction(key({ ctrlKey: true }), 'shift-enter'), 'newline');
  assert.equal(keyAction(key({ shiftKey: true, isComposing: true }), 'shift-enter'), 'default');
});

test('R-14 送信キーの既定は Shift+Enter。選んだ設定は引き継ぐ', () => {
  assert.equal(parseSendKey(null), 'shift-enter');
  assert.equal(parseSendKey('unknown'), 'shift-enter');
  assert.equal(parseSendKey('enter'), 'enter');
  assert.equal(parseSendKey('ctrl-enter'), 'ctrl-enter');
});

test('Enter 以外のキーは何もしない', () => {
  assert.equal(keyAction(key({ key: 'a' }), 'enter'), 'default');
});
