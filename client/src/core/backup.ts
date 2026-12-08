// R-20 この端末の鍵のバックアップが、どの状態にあるか。

export type BackupState = 'unknown' | 'setup' | 'elsewhere' | 'restore' | 'ready';

export interface BackupFacts {
  /** サーバーとの最初の同期が終わった */
  synced: boolean;
  /** アカウントに秘密の保管場所（回復キーで開くもの）がある */
  hasSecretStorage: boolean;
  /** この端末がバックアップを開く鍵を持っている */
  hasBackupKey: boolean;
  /** この端末が本人の端末として署名されている */
  deviceSigned: boolean;
  /** アカウントに本人の署名の鍵（cross-signing）が登録されている */
  hasIdentity: boolean;
  /** その秘密の側を、この端末が持っている */
  holdsIdentityKeys: boolean;
}

export function decideBackup(f: BackupFacts): BackupState {
  if (!f.synced) return 'unknown';
  // 署名の鍵を作り直すには追加の本人確認が要り、passkey の利用者にはできない
  if (!f.hasSecretStorage) return f.hasIdentity && !f.holdsIdentityKeys ? 'elsewhere' : 'setup';
  return f.hasBackupKey && f.deviceSigned ? 'ready' : 'restore';
}
