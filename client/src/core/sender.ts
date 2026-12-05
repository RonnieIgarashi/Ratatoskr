// R-08 非人間マーク / R-13 Bot がいることの常時表示。
// マークは送信者のアカウントの種類だけで決める。本文や送信側の指定では外せない。
// （Matrix では送信者の情報は暗号化の外にあるので、受け取る側で確実に判定できる）

import type { Account, UserId } from './types.js';

export type Badge = 'nonhuman' | null;

export function badgeFor(sender: Pick<Account, 'kind'>): Badge {
  return sender.kind === 'bot' ? 'nonhuman' : null;
}

export const NONHUMAN_LABEL = '非人間';

/** チャットに Bot が参加しているか。参加していれば、画面に常に表示する。 */
export function botsInRoom(members: readonly UserId[], accounts: ReadonlyMap<UserId, Pick<Account, 'kind'>>): UserId[] {
  return members.filter((id) => accounts.get(id)?.kind === 'bot');
}
