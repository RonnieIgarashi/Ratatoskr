// R-20 鍵のバックアップと復元。Matrix の標準の仕組み（秘密の保管場所・回復キー・鍵のバックアップ）を SDK で使う。
// 回復キーは保存しない。この画面を開いている間だけ、メモリに持つ。
import type { MatrixClient } from 'matrix-js-sdk';
import { decodeRecoveryKey, type CryptoCallbacks, type GeneratedSecretStorageKey } from 'matrix-js-sdk/lib/crypto-api/index.js';
import { decideBackup, type BackupState } from '../core/backup.js';

export function secretKeyHolder() {
  let key: Uint8Array<ArrayBuffer> | null = null;
  const callbacks: CryptoCallbacks = {
    getSecretStorageKey: async ({ keys }) => {
      const id = Object.keys(keys)[0];
      return key && id ? [id, key] : null;
    },
    cacheSecretStorageKey: (_id, _info, k) => { key = k; },
  };
  return { callbacks, set: (k: Uint8Array<ArrayBuffer>) => { key = k; } };
}
export type SecretKeyHolder = ReturnType<typeof secretKeyHolder>;

function cryptoOf(client: MatrixClient) {
  const crypto = client.getCrypto();
  if (!crypto) throw new Error('暗号化の準備ができていません');
  return crypto;
}

export async function backupState(client: MatrixClient): Promise<BackupState> {
  const crypto = cryptoOf(client);
  const synced = ['PREPARED', 'SYNCING'].includes(client.getSyncState() ?? '');
  if (!synced) return 'unknown';
  const device = await crypto.getDeviceVerificationStatus(client.getSafeUserId(), client.getDeviceId()!);
  const hasIdentity = await crypto.userHasCrossSigningKeys(client.getSafeUserId(), true);
  const held = (await crypto.getCrossSigningStatus()).privateKeysCachedLocally;
  return decideBackup({
    synced,
    hasIdentity,
    holdsIdentityKeys: held.masterKey && held.selfSigningKey && held.userSigningKey,
    hasSecretStorage: !!(await client.secretStorage.getDefaultKeyId()),
    hasBackupKey: !!(await crypto.getSessionBackupPrivateKey()),
    deviceSigned: !!device?.crossSigningVerified,
  });
}

export function newRecoveryKey(client: MatrixClient): Promise<GeneratedSecretStorageKey> {
  return cryptoOf(client).createRecoveryKeyFromPassphrase();
}

// 本人の署名の鍵を初めて登録するときは、追加の確認なしで送れる
const uploadDeviceSigningKeys = async (send: (auth: null) => Promise<unknown>): Promise<void> => { await send(null); };

/** 初めての設定。利用者が回復キーを保存したあとに呼ぶ */
export async function setupBackup(client: MatrixClient, holder: SecretKeyHolder, generated: GeneratedSecretStorageKey): Promise<void> {
  if ((await backupState(client)) !== 'setup') throw new Error('この端末からは設定できません');
  const crypto = cryptoOf(client);
  holder.set(generated.privateKey);
  await crypto.bootstrapCrossSigning({ authUploadDeviceSigningKeys: uploadDeviceSigningKeys });
  await crypto.bootstrapSecretStorage({
    createSecretStorageKey: async () => generated,
    setupNewSecretStorage: true,
    setupNewKeyBackup: true,
  });
}

/** 回復キーで、この端末を本人の端末にして、過去の鍵を取り戻す。戻り値は取り戻した鍵の数 */
export async function restoreBackup(client: MatrixClient, holder: SecretKeyHolder, recoveryKey: string): Promise<number> {
  const wrong = new Error('回復キーが違います');
  let key: Uint8Array<ArrayBuffer>;
  try {
    key = decodeRecoveryKey(recoveryKey.trim());
  } catch {
    throw wrong;
  }
  const stored = await client.secretStorage.getKey();
  if (!stored || !(await client.secretStorage.checkKey(key, stored[1]))) throw wrong;
  const crypto = cryptoOf(client);
  holder.set(key);
  // 本人の公開鍵を先に取ってくる。まだ持っていないと、秘密鍵の取り込みに失敗する
  await crypto.userHasCrossSigningKeys(client.getSafeUserId(), true);
  await crypto.bootstrapCrossSigning({ authUploadDeviceSigningKeys: uploadDeviceSigningKeys });
  await crypto.loadSessionBackupPrivateKeyFromSecretStorage();
  await crypto.checkKeyBackupAndEnable();
  return (await crypto.restoreKeyBackup()).imported;
}
