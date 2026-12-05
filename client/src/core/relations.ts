// R-04 Friend／Linked のシグナル。
// 見る人ごとに決まる。自分が紹介リンクを送って登録した人、または相手から紹介リンクが送られて
// 自分が承諾した人は Friend。それ以外は Linked。管理者（ロニー）との接点は関係ない。

import type { Referral, UserId } from './types.js';

export type Relation = 'self' | 'friend' | 'linked';

export function relationOf(viewer: UserId, other: UserId, referrals: readonly Referral[]): Relation {
  if (viewer === other) return 'self';
  const direct = referrals.some(
    (r) => (r.inviter === viewer && r.invitee === other) || (r.inviter === other && r.invitee === viewer),
  );
  return direct ? 'friend' : 'linked';
}

export const RELATION_LABEL: Record<Exclude<Relation, 'self'>, string> = {
  friend: 'Friend',
  linked: 'Linked',
};
