// 本番の窓口。Matrix の SDK を使う。書き込みはすべて端末の鍵で署名して関所に送る（R-11・D-07）。
// 暗号化と復号は SDK の中（vodozemac の WASM）で行う（R-03）。
import { ClientEvent, HttpApiEvent, MatrixEventEvent, RoomEvent, SyncState, createClient, type MatrixClient } from 'matrix-js-sdk';
import { signingFetch } from '../core/signedfetch.js';
import { toMessage } from '../core/timeline.js';
import type { GeneratedSecretStorageKey } from 'matrix-js-sdk/lib/crypto-api/index.js';
import type { BackupState } from '../core/backup.js';
import type { Account, Message, Room, Space, UserId } from '../core/types.js';
import type { Session } from '../session.js';
import { backupState, newRecoveryKey, restoreBackup, secretKeyHolder, setupBackup, type SecretKeyHolder } from './backup.js';
import type { ChatGateway } from './types.js';

const SPACE: Space = { id: 'main', name: 'Ratatoskr', mode: 'kept' };

export class MatrixGateway implements ChatGateway {
  readonly canDelete = false; // 履歴の削除（R-05）は第2段階
  private constructor(private readonly client: MatrixClient, readonly me: UserId, private readonly cryptoPrefix: string, private readonly holder: SecretKeyHolder) {}

  static async start(session: Session, onChange: () => void, onSignedOut: () => void): Promise<MatrixGateway> {
    const holder = secretKeyHolder();
    const client = createClient({
      cryptoCallbacks: holder.callbacks,
      baseUrl: location.origin,
      accessToken: session.accessToken,
      userId: session.userId,
      deviceId: session.deviceId,
      fetchFn: signingFetch(session.key.privateKey, (u, i) => fetch(u, i)),
    });
    const prefix = `rata-crypto-${session.userId}-${session.deviceId}`;
    // IndexedDB が使えない環境では、鍵はこのタブの間だけ持つ（R-16）
    await client.initRustCrypto({ useIndexedDB: typeof indexedDB !== 'undefined', cryptoDatabasePrefix: prefix });
    client.on(RoomEvent.Timeline, onChange);
    client.on(RoomEvent.Name, onChange);
    client.on(ClientEvent.AccountData, onChange); // 別の端末で回復キーを作ったとき（R-20）
    client.on(RoomEvent.MyMembership, onChange);
    client.on(MatrixEventEvent.Decrypted, onChange);
    client.on(ClientEvent.Sync, (state) => {
      if (state === SyncState.Prepared) onChange();
    });
    client.on(HttpApiEvent.SessionLoggedOut, onSignedOut);
    await client.startClient({ initialSyncLimit: 30 });
    return new MatrixGateway(client, session.userId, prefix, holder);
  }

  accounts(): ReadonlyMap<UserId, Account> {
    const map = new Map<UserId, Account>();
    for (const r of this.joined()) {
      for (const m of r.getMembers()) map.set(m.userId, { id: m.userId, displayName: m.name, kind: 'human' });
    }
    return map;
  }
  referrals(): null {
    return null; // 紹介の記録を画面に出すのはこれから（R-04）
  }
  spaces(): readonly Space[] {
    return [SPACE];
  }
  rooms(): readonly Room[] {
    return this.joined().map((r) => ({
      id: r.roomId, spaceId: SPACE.id, name: r.name, startedAt: 0, members: r.getJoinedMembers().map((m) => m.userId),
    }));
  }
  messages(roomId: string): readonly Message[] {
    const events = this.client.getRoom(roomId)?.getLiveTimeline().getEvents() ?? [];
    return events.flatMap((e) => {
      const m = toMessage(roomId, {
        id: e.getId() ?? '', sender: e.getSender() ?? '', sentAt: e.getTs(), type: e.getType(),
        body: e.getContent().body, failed: e.isDecryptionFailure(),
      });
      return m ? [m] : [];
    });
  }
  async send(roomId: string, body: string): Promise<void> {
    await this.client.sendTextMessage(roomId, body);
  }
  deleteRoomHistory(): void {
    throw new Error('履歴の削除はまだ使えません');
  }

  // R-20 鍵のバックアップと復元
  backupState(): Promise<BackupState> {
    return backupState(this.client);
  }
  newRecoveryKey(): Promise<GeneratedSecretStorageKey> {
    return newRecoveryKey(this.client);
  }
  setupBackup(key: GeneratedSecretStorageKey): Promise<void> {
    return setupBackup(this.client, this.holder, key);
  }
  restoreBackup(recoveryKey: string): Promise<number> {
    return restoreBackup(this.client, this.holder, recoveryKey);
  }

  /** ログアウト。この端末のトークンと暗号の鍵を消す */
  async logout(): Promise<void> {
    await this.client.logout(true);
    await this.client.clearStores({ cryptoDatabasePrefix: this.cryptoPrefix });
  }

  private joined() {
    return this.client.getRooms().filter((r) => r.getMyMembership() === 'join' && !r.isSpaceRoom());
  }
}
