// 登録コードを発行する（管理者用）。コードは画面に出すか、--out のファイル（server/data/ など、コミットしない場所）に書く。
// 記録にはコードの SHA-256 だけを残す。
//
// 既にいるユーザーに passkey を足す（1回限り・24時間）：
//   npm run gate:invite -- <ユーザー名> [--out <ファイル>]
// 新しい人を招く紹介リンク（1回限り・72時間。紹介する人と Friend になる。R-01・R-04・D-10）：
//   npm run gate:invite -- --new <紹介する人のユーザー名> [--out <ファイル>]
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { INVITE_TTL_MS, canInvite, inviteUsable } from '../../../client/src/core/invite.js';
import { loadConfig } from './config.js';
import { Store, hashCode } from './store.js';

const ENROLL_TTL_MS = 24 * 60 * 60_000;
const args = process.argv.slice(2);
const isNew = args[0] === '--new';
const username = isNew ? args[1] : args[0];
const outIdx = args.indexOf('--out');
if (!username || !/^[a-z0-9._=-]+$/.test(username)) {
  console.error('使い方：npm run gate:invite -- <ユーザー名> [--out <ファイル>]\n　　　　npm run gate:invite -- --new <紹介する人> [--out <ファイル>]');
  process.exit(1);
}
const cfg = loadConfig();
const r = await fetch(`${cfg.synapse}/_matrix/client/v3/profile/${encodeURIComponent(`@${username}:${cfg.serverName}`)}`);
if (r.status === 404) {
  console.error(`@${username}:${cfg.serverName} は Synapse にいません`);
  process.exit(1);
}

const code = randomBytes(24).toString('base64url');
const store = new Store(cfg.dataFile);
let url: string;
let what: string;
if (isNew) {
  const now = Date.now();
  store.update((d) => {
    const pending = Object.values(d.invites).filter((i) => inviteUsable(i, now, 'new'));
    const verdict = canInvite({
      users: Object.keys(d.users).length, pendingTotal: pending.length,
      pendingByInviter: pending.filter((i) => i.inviter === username).length, max: cfg.maxUsers,
    });
    if (verdict !== 'ok') {
      console.error(verdict === 'full' ? `人数の上限（${cfg.maxUsers}人）に達しています（RATA_MAX_USERS で増やせます）` : `@${username} の未使用の紹介リンクが多すぎます`);
      process.exit(1);
    }
    d.invites[hashCode(code)] = { kind: 'new', inviter: username, expiresAt: now + INVITE_TTL_MS };
  });
  url = `${cfg.origin}/gate.html#join=${code}`;
  what = `@${username} からの紹介リンク（72時間・1回限り）`;
} else {
  store.update((d) => { d.invites[hashCode(code)] = { username, expiresAt: Date.now() + ENROLL_TTL_MS }; });
  url = `${cfg.origin}/gate.html#enroll=${code}`;
  what = `@${username} の passkey 登録用 URL（24時間・1回限り）`;
}
if (outIdx >= 0 && args[outIdx + 1]) {
  writeFileSync(args[outIdx + 1], url + '\n', 'utf8');
  console.log(`${what}を ${args[outIdx + 1]} に書きました`);
} else {
  console.log(`${what}：\n${url}`);
}
