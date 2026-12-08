// 画面から見たチャットの窓口。中身は Matrix（本番）と、デモ用の mock の2つ。
// 画面は Matrix の SDK を直接触らず、この窓口だけを使う（差し替え・テストのため）。

import type { Account, Message, Referral, Room, Space, UserId } from '../core/types.js';

export interface ChatGateway {
  readonly me: UserId;
  accounts(): ReadonlyMap<UserId, Account>;
  /** null は、紹介の記録がまだ分からない（Friend／Linked を表示しない） */
  referrals(): readonly Referral[] | null;
  readonly canDelete: boolean;
  spaces(): readonly Space[];
  rooms(spaceId: string): readonly Room[];
  messages(roomId: string): readonly Message[];
  send(roomId: string, body: string): Message | Promise<void>;
  /** 参加者による削除（R-05）。確認済みであることを呼び出し側が保証する。 */
  deleteRoomHistory(roomId: string): void;
}
