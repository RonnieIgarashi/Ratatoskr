// 既にいるユーザーに、passkey の登録コード（1回限り・24時間）を発行する。
// 使い方：npm run gate:invite -- <ユーザー名> [--out <ファイル>]
// コードは画面に出すか、--out のファイル（server/data/ など、コミットしない場所）に書く。記録にはコードの SHA-256 だけを残す
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { loadConfig } from './config.js';
import { Store, hashCode } from './store.js';

const TTL_MS = 24 * 60 * 60_000;
const args = process.argv.slice(2);
const username = args[0];
const outIdx = args.indexOf('--out');
if (!username || !/^[a-z0-9._=-]+$/.test(username)) {
  console.error('使い方：npm run gate:invite -- <ユーザー名（小文字）> [--out <ファイル>]');
  process.exit(1);
}
const cfg = loadConfig();
const r = await fetch(`${cfg.synapse}/_matrix/client/v3/profile/${encodeURIComponent(`@${username}:${cfg.serverName}`)}`);
if (r.status === 404) {
  console.error(`@${username}:${cfg.serverName} は Synapse にいません（新しい人の登録は紹介リンクで行う予定）`);
  process.exit(1);
}
const code = randomBytes(24).toString('base64url');
new Store(cfg.dataFile).update((d) => { d.invites[hashCode(code)] = { username, expiresAt: Date.now() + TTL_MS }; });
const url = `${cfg.origin}/gate.html#enroll=${code}`;
if (outIdx >= 0 && args[outIdx + 1]) {
  writeFileSync(args[outIdx + 1], url + '\n', 'utf8');
  console.log(`@${username} の登録用 URL を ${args[outIdx + 1]} に書きました（24時間・1回限り）`);
} else {
  console.log(`@${username} の登録用 URL（24時間・1回限り）：\n${url}`);
}
