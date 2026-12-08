// デモ用の窓口。サーバーなしで画面を確かめるためのもの。人物はすべて架空。

import { isExpired } from '../core/retention.js';
import type { Account, Message, Referral, Room, Space, UserId } from '../core/types.js';
import type { ChatGateway } from './types.js';

const HOUR = 3_600_000;

export class MockGateway implements ChatGateway {
  readonly me: UserId = '@me:ratatoskr.local';
  readonly canDelete = true;
  private readonly accountMap = new Map<UserId, Account>();
  private readonly referralList: Referral[] = [];
  private readonly spaceList: Space[] = [];
  private readonly roomList: Room[] = [];
  private messageList: Message[] = [];
  private seq = 0;

  constructor(private readonly now: () => number = () => Date.now()) {
    const t = this.now();
    const acc = (id: string, displayName: string, kind: Account['kind'] = 'human') =>
      this.accountMap.set(id, { id, displayName, kind });
    acc(this.me, 'あなた');
    acc('@sora:ratatoskr.local', 'ソラ');
    acc('@kai:ratatoskr.local', 'カイ');
    acc('@mina:ratatoskr.local', 'ミナ');
    acc('@weather-bot:ratatoskr.local', 'お天気ボット', 'bot');

    // あなた → ソラ を紹介、カイ → あなた を紹介（どちらも Friend）。ミナはカイの紹介（あなたから見て Linked）
    this.referralList.push(
      { inviter: this.me, invitee: '@sora:ratatoskr.local' },
      { inviter: '@kai:ratatoskr.local', invitee: this.me },
      { inviter: '@kai:ratatoskr.local', invitee: '@mina:ratatoskr.local' },
    );

    this.spaceList.push(
      { id: 'sp-friends', name: 'いつもの仲間', mode: 'kept' },
      { id: 'sp-secret', name: 'ないしょ話', mode: 'anonymous' },
    );

    const everyone = [this.me, '@sora:ratatoskr.local', '@kai:ratatoskr.local', '@mina:ratatoskr.local'];
    this.roomList.push(
      { id: 'rm-general', spaceId: 'sp-friends', name: '雑談', startedAt: t - 72 * HOUR, members: everyone },
      {
        id: 'rm-cooking',
        spaceId: 'sp-friends',
        name: '料理',
        startedAt: t - 30 * HOUR,
        members: [...everyone, '@weather-bot:ratatoskr.local'],
      },
      { id: 'rm-secret', spaceId: 'sp-secret', name: '週末の相談', startedAt: t - 3 * HOUR, members: [this.me, '@kai:ratatoskr.local'] },
    );

    const msg = (roomId: string, sender: UserId, body: string, agoMin: number) =>
      this.messageList.push({ id: `m${++this.seq}`, roomId, sender, body, sentAt: t - agoMin * 60_000 });
    msg('rm-general', '@sora:ratatoskr.local', 'ラタ、動いてる？', 50);
    msg('rm-general', this.me, '動いてる。まだデモだけど', 48);
    msg('rm-general', '@mina:ratatoskr.local', 'はじめまして、カイの紹介で来ました', 30);
    msg('rm-cooking', '@kai:ratatoskr.local', '明日の買い出し、雨かな', 20);
    msg('rm-cooking', '@weather-bot:ratatoskr.local', '明日の東京は くもりのち雨、降水確率 60% です。', 19);
    msg('rm-cooking', this.me, '傘いるね。クリームチーズ買ってくる', 15);
    msg('rm-secret', '@kai:ratatoskr.local', 'このスペースは 48 時間で消えるよ', 10);
  }

  accounts(): ReadonlyMap<UserId, Account> {
    return this.accountMap;
  }
  referrals(): readonly Referral[] {
    return this.referralList;
  }
  spaces(): readonly Space[] {
    return this.spaceList;
  }
  rooms(spaceId: string): readonly Room[] {
    const space = this.spaceList.find((s) => s.id === spaceId);
    if (!space) return [];
    return this.roomList.filter((r) => r.spaceId === spaceId && !isExpired(space.mode, r, this.now()));
  }
  messages(roomId: string): readonly Message[] {
    return this.messageList.filter((m) => m.roomId === roomId).sort((a, b) => a.sentAt - b.sentAt);
  }
  send(roomId: string, body: string): Message {
    const m: Message = { id: `m${++this.seq}`, roomId, sender: this.me, body, sentAt: this.now() };
    this.messageList.push(m);
    return m;
  }
  deleteRoomHistory(roomId: string): void {
    this.messageList = this.messageList.filter((m) => m.roomId !== roomId);
  }
}
