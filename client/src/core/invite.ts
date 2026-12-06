// 紹介リンクでの新規登録（R-01・R-18・D-10）の判定。画面と関所が同じものを使う。

export const INVITE_TTL_MS = 72 * 60 * 60_000;
export const MAX_PENDING_PER_INVITER = 3;

/** 管理用・紛らわしい名前（Matrix の ID になり、あとから変えられないので最初から止める） */
const RESERVED = new Set([
  'admin', 'administrator', 'rata-admin', 'root', 'ratatoskr', 'system', 'support', 'staff',
  'bot', 'moderator', 'mod', 'official', 'security', 'synapse', 'matrix', 'server', 'notice',
]);

/** ユーザー名に問題があれば理由を返す。問題なければ null */
export function usernameProblem(name: string): string | null {
  if (!/^[a-z0-9._-]{3,20}$/.test(name)) return 'ユーザー名は、小文字の英字・数字・「. _ -」の3〜20文字にしてください';
  if (RESERVED.has(name)) return 'この名前は使えません';
  return null;
}

/** 関所に記録する登録コード。kind が 'new' なら紹介リンク（新規登録）、なければ既存ユーザーの passkey 追加 */
export interface StoredInvite {
  kind?: 'new';
  inviter?: string; // 紹介した人（localpart）
  username?: string; // passkey 追加の対象（localpart）
  expiresAt: number;
}

export function inviteUsable(invite: StoredInvite | undefined, now: number, purpose: 'new' | 'enroll'): boolean {
  if (!invite || invite.expiresAt < now) return false;
  return purpose === 'new' ? invite.kind === 'new' && !!invite.inviter : invite.kind !== 'new' && !!invite.username;
}

export interface Capacity {
  users: number; // 登録済みの人数（管理者を除く）
  pendingTotal: number; // 未使用の紹介リンクの数
  pendingByInviter: number; // 紹介する人が持っている未使用の紹介リンクの数
  max: number;
}

export function canInvite(c: Capacity): 'ok' | 'full' | 'too_many_pending' {
  if (c.users + c.pendingTotal >= c.max) return 'full';
  if (c.pendingByInviter >= MAX_PENDING_PER_INVITER) return 'too_many_pending';
  return 'ok';
}

/** Synapse の管理者用登録 API（/_synapse/admin/v1/register）に付ける HMAC-SHA1（16進） */
export async function registrationMac(secret: string, nonce: string, user: string, password: string, admin: boolean): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode([nonce, user, password, admin ? 'admin' : 'notadmin'].join('\0')));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
