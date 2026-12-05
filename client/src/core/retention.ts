// R-05 / R-06 / R-07 チャットの保持と削除。
// 非匿名スペース：参加者の誰かが削除ボタンを押し、「削除しますか」に同意したら全員分が消える。
// 匿名スペース：チャットを始めてから 48 時間で自動で消える。非匿名と同じ手動削除もできる。

import type { RetentionMode, Room } from './types.js';

export const ANONYMOUS_TTL_MS = 48 * 60 * 60 * 1000;

/** 自動削除の時刻。非匿名スペースには自動削除がないので null。 */
export function autoDeleteAt(mode: RetentionMode, room: Pick<Room, 'startedAt'>): number | null {
  return mode === 'anonymous' ? room.startedAt + ANONYMOUS_TTL_MS : null;
}

export function isExpired(mode: RetentionMode, room: Pick<Room, 'startedAt'>, now: number): boolean {
  const at = autoDeleteAt(mode, room);
  return at !== null && now >= at;
}

/** 残り時間の表示（例：「残り 47時間12分」）。非匿名は null。 */
export function remainingLabel(mode: RetentionMode, room: Pick<Room, 'startedAt'>, now: number): string | null {
  const at = autoDeleteAt(mode, room);
  if (at === null) return null;
  const left = Math.max(0, at - now);
  const h = Math.floor(left / 3_600_000);
  const m = Math.floor((left % 3_600_000) / 60_000);
  return `残り ${h}時間${m}分`;
}

/** R-07 確認画面の文言。1人の操作で全員の履歴が消えることを必ず伝える。 */
export const DELETE_CONFIRM_MESSAGE =
  'このチャットを削除しますか？\n参加者全員の履歴が消え、元に戻せません。\n（相手が保存したスクリーンショットまでは消せません）';

export type DeleteDecision =
  | { ok: true; scope: 'all-participants' }
  | { ok: false; reason: 'not-confirmed' | 'not-a-member' };

/** 削除してよいかの判定。参加者本人が確認に同意したときだけ、全員分を消す。 */
export function decideDelete(requester: string, room: Pick<Room, 'members'>, confirmed: boolean): DeleteDecision {
  if (!room.members.includes(requester)) return { ok: false, reason: 'not-a-member' };
  if (!confirmed) return { ok: false, reason: 'not-confirmed' };
  return { ok: true, scope: 'all-participants' };
}
