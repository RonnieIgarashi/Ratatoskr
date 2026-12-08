// R-20 鍵のバックアップと復元
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideBackup } from '../client/src/core/backup.js';

const base = { synced: true, hasSecretStorage: true, hasBackupKey: true, deviceSigned: true, hasIdentity: true, holdsIdentityKeys: true };

test('R-20 サーバーとの同期が終わるまでは判断しない（あるバックアップを作り直さないため）', () => {
  assert.equal(decideBackup({ ...base, synced: false, hasSecretStorage: false }), 'unknown');
});

test('R-20 まだバックアップがなければ、設定をすすめる', () => {
  assert.equal(decideBackup({ ...base, hasSecretStorage: false, hasBackupKey: false, deviceSigned: false, hasIdentity: false, holdsIdentityKeys: false }), 'setup');
});

test('R-20 バックアップがあるのに、この端末が鍵を持たないか承認されていなければ、復元をすすめる', () => {
  assert.equal(decideBackup({ ...base, hasBackupKey: false }), 'restore');
  assert.equal(decideBackup({ ...base, deviceSigned: false }), 'restore');
});

test('R-20 鍵を持ち、承認されていれば、何もすすめない', () => {
  assert.equal(decideBackup(base), 'ready');
});

test('PM-20261209-1 R-20 署名の鍵が別の端末にだけあるときは、ここで設定させず、その端末を案内する', () => {
  assert.equal(decideBackup({ ...base, hasSecretStorage: false, hasBackupKey: false, holdsIdentityKeys: false }), 'elsewhere');
});

test('R-20 署名の鍵をこの端末が持っていれば、ここで設定できる', () => {
  assert.equal(decideBackup({ ...base, hasSecretStorage: false, hasBackupKey: false }), 'setup');
});
