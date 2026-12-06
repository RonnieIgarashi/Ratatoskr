// 関所の設定。秘密（JWT の合言葉）は server/.env から読む（コミットしない）。
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface GateConfig {
  root: string; // リポジトリの場所（ここから画面のファイルとデータを探す）
  port: number;
  origin: string; // passkey の確認に使う。画面を開くときの URL と一致させる
  rpId: string;
  rpName: string;
  synapse: string; // 中継先
  serverName: string;
  jwtSecret: Uint8Array;
  registrationSecret?: string; // Synapse の registration_shared_secret（紹介リンクでの新規登録に使う。D-10）
  maxUsers: number; // 管理者を除く人数の上限（R-18）
  dataFile: string;
}

function readEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const i = line.indexOf('=');
    if (i > 0 && !line.trimStart().startsWith('#')) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}

/** 生成済みの homeserver.yaml から registration_shared_secret を読む（開発用。本番は環境変数で渡す） */
function readSharedSecret(root: string): string | undefined {
  const file = join(root, 'server', 'synapse', 'homeserver.yaml');
  if (!existsSync(file)) return undefined;
  const m = /^registration_shared_secret:\s*(.+)$/m.exec(readFileSync(file, 'utf8'));
  return m ? m[1].trim().replace(/^(['"])(.*)\1$/, '$2') : undefined;
}

/** リポジトリの場所。ビルド後のこのファイル（.gate-build/services/gate/src/config.js）から4つ上 */
export const REPO_ROOT = resolve(fileURLToPath(import.meta.url), '..', '..', '..', '..', '..');

export function loadConfig(root: string = REPO_ROOT): GateConfig {
  const env = { ...readEnvFile(join(root, 'server', '.env')), ...process.env } as Record<string, string | undefined>;
  const secret = env.RATA_JWT_SECRET;
  if (!secret || secret === 'change-me' || secret.length < 32) {
    throw new Error('RATA_JWT_SECRET がありません。server/.env に32文字以上で書いてください（server/README.md）');
  }
  const port = Number(env.RATA_GATE_PORT ?? 5822);
  const origin = env.RATA_ORIGIN ?? `http://localhost:${port}`;
  return {
    root,
    port,
    origin,
    rpId: new URL(origin).hostname,
    rpName: 'Ratatoskr',
    synapse: env.RATA_SYNAPSE ?? 'http://127.0.0.1:8008',
    serverName: env.RATA_SERVER_NAME ?? 'ratatoskr.local',
    jwtSecret: new TextEncoder().encode(secret),
    registrationSecret: env.RATA_REGISTRATION_SECRET || readSharedSecret(root),
    maxUsers: Number(env.RATA_MAX_USERS ?? 20),
    dataFile: join(root, 'server', 'data', 'gate.json'),
  };
}
