// R-16 R-11 端末で鍵を保存できるかの確認（iPhone など）。判定だけをここに置き、画面は check.ts。

export type CheckId =
  | 'secure' // HTTPS などの安全な接続か（WebCrypto・passkey の前提）
  | 'indexeddb' // ブラウザ内のデータベースに保存できるか
  | 'cryptokey' // 取り出せない鍵を作って保存・署名できるか（関所 案A）
  | 'keysurvival' // 日を置いても鍵が残っているか
  | 'persist' // 保存を消されにくくする設定が効くか
  | 'wasm' // Matrix の暗号処理（WASM）を動かせるか
  | 'webauthn' // passkey（Face ID）が使えるか
  | 'standalone'; // ホーム画面から開いたか

export type CheckStatus = 'ok' | 'ng' | 'warn' | 'pending';

export interface CheckResult {
  id: CheckId;
  status: CheckStatus;
  detail: string;
}

/** これが全部 ok でないと、Ratatoskr の暗号と関所は動かない */
export const REQUIRED: readonly CheckId[] = ['secure', 'indexeddb', 'cryptokey', 'wasm', 'webauthn'];

export type Verdict = 'ready' | 'blocked' | 'unknown';

/** 必須の項目が1つでも ng なら blocked、足りない・未確定があれば unknown、全部 ok なら ready */
export function verdict(results: readonly CheckResult[]): Verdict {
  const byId = new Map(results.map((r) => [r.id, r.status]));
  if (REQUIRED.some((id) => byId.get(id) === 'ng')) return 'blocked';
  if (REQUIRED.some((id) => byId.get(id) !== 'ok')) return 'unknown';
  return 'ready';
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** 日数（切り捨て）。時計が戻っていたら 0 */
export function daysBetween(fromMs: number, toMs: number): number {
  return Math.max(0, Math.floor((toMs - fromMs) / DAY_MS));
}

/** Safari は7日間使わないサイトの保存データを消すことがあるため、7日を確認の目安にする */
export const SURVIVAL_DAYS = 7;

/**
 * 日を置いても鍵が残っているか。
 * firstSavedAt: 前に保存した時刻（なければ初回）。signedOk: 保存してあった鍵で署名・検証できたか
 */
export function keySurvival(firstSavedAt: number | null, now: number, signedOk: boolean): CheckResult {
  if (firstSavedAt === null) {
    return { id: 'keysurvival', status: 'pending', detail: `初めて保存しました。${SURVIVAL_DAYS}日以上あけて、同じ開き方でもう一度開いてください。iPhone ではホーム画面のアプリとブラウザで保存場所が別なので、開き方を変えると「初めて」と出ます（同じ開き方で「初めて」と出たら、消されています）` };
  }
  const days = daysBetween(firstSavedAt, now);
  if (!signedOk) return { id: 'keysurvival', status: 'ng', detail: `${days}日前の鍵は残っていましたが、署名できませんでした` };
  if (days >= SURVIVAL_DAYS) return { id: 'keysurvival', status: 'ok', detail: `${days}日たっても鍵が残っていて、署名できました` };
  return { id: 'keysurvival', status: 'pending', detail: `${days}日前の鍵が残っていました。${SURVIVAL_DAYS}日以上たってからもう一度確かめます` };
}
