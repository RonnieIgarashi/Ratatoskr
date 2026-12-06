// 関所の記録（passkey・端末の鍵・登録コード・紹介の記録）。第0段階は JSON ファイル（server/data/gate.json、コミットしない）。
// 登録コードの発行（invite.ts）が別のプロセスから書くので、変えるたびに読み直してから書く。
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { StoredInvite } from '../../../client/src/core/invite.js';

export interface StoredCredential {
  id: string; // base64url
  publicKey: string; // base64url（COSE）
  counter: number;
  transports?: string[];
  createdAt: number;
}

export interface GateUser {
  webauthnUserId: string; // base64url。passkey に入れる、名前を含まない識別子
  credentials: StoredCredential[];
}

export interface GateData {
  users: Record<string, GateUser>; // キーはユーザー名（localpart）
  deviceKeys: Record<string, { jwk: JsonWebKey; createdAt: number }>; // キーは「@user:server|DEVICEID」
  invites: Record<string, StoredInvite>; // キーは登録コードの SHA-256（コードそのものは残さない）
  referrals: { inviter: string; invitee: string; at: number }[]; // 紹介リンクで登録した記録（R-04 の Friend）。localpart
}

const empty = (): GateData => ({ users: {}, deviceKeys: {}, invites: {}, referrals: [] });

export const hashCode = (code: string): string => createHash('sha256').update(code).digest('base64url');
export const deviceKeyId = (userId: string, deviceId: string): string => `${userId}|${deviceId}`;

export class Store {
  constructor(private readonly file: string) {}

  read(): GateData {
    if (!existsSync(this.file)) return empty();
    return { ...empty(), ...(JSON.parse(readFileSync(this.file, 'utf8')) as Partial<GateData>) };
  }

  /** 読み直して変えて書く。途中で落ちても壊れないよう、別名で書いてから置き換える */
  update<T>(fn: (d: GateData) => T): T {
    const d = this.read();
    const result = fn(d);
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    writeFileSync(tmp, JSON.stringify(d, null, 2), 'utf8');
    renameSync(tmp, this.file);
    return result;
  }
}
