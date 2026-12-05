// R-16 R-11 端末の確認ページの判定
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keySurvival, verdict, daysBetween, REQUIRED, type CheckResult } from '../client/src/core/devicecheck.js';

const allOk = (): CheckResult[] => REQUIRED.map((id) => ({ id, status: 'ok', detail: '' }));
const DAY = 24 * 60 * 60 * 1000;

test('R-16 必須の項目がすべて ok なら使える（ready）', () => {
  assert.equal(verdict(allOk()), 'ready');
});

test('R-16 必須の項目が1つでも ng なら使えない（blocked）', () => {
  const r = allOk().map((x) => (x.id === 'cryptokey' ? { ...x, status: 'ng' as const } : x));
  assert.equal(verdict(r), 'blocked');
});

test('R-16 必須の項目が足りない・未確定なら判断できない（unknown）', () => {
  assert.equal(verdict(allOk().filter((x) => x.id !== 'wasm')), 'unknown');
  const r = allOk().map((x) => (x.id === 'webauthn' ? { ...x, status: 'pending' as const } : x));
  assert.equal(verdict(r), 'unknown');
});

test('R-16 任意の項目（ホーム画面から開いたか など）は判定に影響しない', () => {
  assert.equal(verdict([...allOk(), { id: 'standalone', status: 'ng', detail: '' }]), 'ready');
});

test('R-11 初回は鍵の残り具合を判断しない（pending）', () => {
  assert.equal(keySurvival(null, 0, false).status, 'pending');
});

test('R-11 7日たって鍵で署名できれば ok、7日未満なら pending', () => {
  assert.equal(keySurvival(0, 7 * DAY, true).status, 'ok');
  assert.equal(keySurvival(0, 6 * DAY, true).status, 'pending');
});

test('R-11 鍵が残っていても署名できなければ ng', () => {
  assert.equal(keySurvival(0, 8 * DAY, false).status, 'ng');
});

test('R-16 日数は切り捨てで、時計が戻っても負にならない', () => {
  assert.equal(daysBetween(0, 1.9 * DAY), 1);
  assert.equal(daysBetween(DAY, 0), 0);
});
