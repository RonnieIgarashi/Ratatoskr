// 画面と Matrix の橋渡しで共通に使う型。Matrix の SDK に依存しない（テストしやすくするため）。

export type UserId = string;

/** アカウントの種類。Bot は専用アカウントでしか参加できない（R-08, R-10）。 */
export type AccountKind = 'human' | 'bot';

export interface Account {
  id: UserId;
  displayName: string;
  kind: AccountKind;
}

/** 紹介リンクの記録。送った人（inviter）と、登録・承諾した人（invitee）の組（R-04）。 */
export interface Referral {
  inviter: UserId;
  invitee: UserId;
}

/** スペースの保持モード。非匿名は残す、匿名は消える（R-05, R-06）。 */
export type RetentionMode = 'kept' | 'anonymous';

export interface Space {
  id: string;
  name: string;
  mode: RetentionMode;
}

export interface Room {
  id: string;
  spaceId: string;
  name: string;
  /** 匿名スペースのチャットを始めた時刻（ミリ秒）。48 時間の起点（R-06）。 */
  startedAt: number;
  members: UserId[];
}

export interface Message {
  id: string;
  roomId: string;
  sender: UserId;
  body: string;
  sentAt: number;
}
