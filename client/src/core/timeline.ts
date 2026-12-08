// Matrix の出来事を、画面に出すメッセージにする。
import type { Message } from './types.js';

export const UNDECRYPTABLE = '🔒 この端末では読めないメッセージです（鍵がありません）';

export interface TimelineEvent {
  id: string;
  sender: string;
  sentAt: number;
  type: string;
  body: unknown;
  /** 復号に失敗した */
  failed: boolean;
}

export function toMessage(roomId: string, e: TimelineEvent): Message | null {
  const base = { id: e.id, roomId, sender: e.sender, sentAt: e.sentAt };
  if (e.failed) return { ...base, body: UNDECRYPTABLE };
  if (e.type !== 'm.room.message' || typeof e.body !== 'string') return null;
  return { ...base, body: e.body };
}
