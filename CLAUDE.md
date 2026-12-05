# Ratatoskr — 開発のきまり（Claude 向け）

親しい友人向けのメッセージアプリ。Matrix を土台に、画面（PWA）と独自機能を作る。
**公開リポジトリ。** 友人の名前・連絡先・個人の事情、サーバーの秘密（鍵・トークン・パスワード）は書かない、コミットしない。

## まず読むもの

| ファイル | 内容 |
|---------|------|
| `docs/REQUIREMENTS.md` | 要件一覧（ID 付き）。**作業はすべてここの ID から始める** |
| `docs/ARCHITECTURE.md` | 構成と、誰が何を作るか |
| `docs/DECISIONS.md` | 決めたことと理由（あとから覆すときに読む） |
| `docs/postmortems/` | ふりかえり。過去の失敗と再発防止 |

## 開発のループ（要件 → 実装 → 確認 → ふりかえり）

1. **要件から始める**：どの R-xx の作業かを決める。表にない要件なら、先に `docs/REQUIREMENTS.md` に足し、Ronnie に確認する。あいまいな点は「確認待ち（Q-xx）」に書き、仮の扱いを明記して進める
2. **テストを先に**：判定・計算・状態の変化は `client/src/core/` に純粋な関数として書き、テスト名に R-xx を入れる
3. **画面は薄く**：`client/src/app.ts` は core と gateway を呼ぶだけ。判定を画面に書かない
4. **確認**：`npm run check`（ビルド・テスト・要件とテストのつながり）が通ってから「できた」と言う。画面に関わる変更は、ブラウザで実際に開いて確かめる
5. **ふりかえり**：要件からのずれ・バグが見つかったら、直す前に `docs/postmortems/PM-YYYYMMDD-n.md` を作る。原因を2〜3段掘り、再発防止（テスト・きまり・自動確認のどれか）まで入れる。Ronnie に言われる前に、自分で見つけたものも同じ扱い
6. **学びを戻す**：繰り返しそうな学びは、下の「学んだこと」に1行で足す。次の作業はこの節を読んでから始める

## 守ること

- 暗号の仕組みは自作しない（Matrix の vodozemac を使う）
- 文字列は `textContent` で入れる。`innerHTML` を使わない
- 外部の CDN・フォント・計測スクリプトを読み込まない（R-15）。CSP を緩めない
- `localStorage` などの保存は try/catch で囲み、保存できない環境（Tor Browser）でも動くようにする（R-16）
- サーバーの設定の生成物・秘密は `.gitignore` 済みの場所に置く。テンプレートだけをコミットする

## コマンド

```bash
npm install
npm run build     # client/src → client/public/js
npm test          # node --test
npm run trace     # 要件・テスト・ふりかえりのつながり
npm run check     # 上の3つ
npm run serve     # http://127.0.0.1:5820/
npm run gate      # 関所 http://localhost:5822/（Synapse を先に起動）
npm run gate:e2e  # 関所の通しテスト（Synapse が要る。npm run check には入れていない）
```

git は WSL の Ubuntu で実行する（`wsl -d Ubuntu bash -c "cd /mnt/c/Users/ronni/programming/typescript/ratatoskr && git ..."`）。push は Ronnie の確認のあと。

## 学んだこと

（ふりかえりから得た、次から気をつけることを1行ずつ。日付と PM の ID を添える）

- 2026-12-05 PM-20261205-1：構成ファイルは書いただけで終わらせず、実際に起動してログまで見る。docker-compose の `depends_on` は起動順だけで「準備完了」を待たないので、healthcheck と `service_healthy` を使う
- 2026-12-05 PM-20261205-2：「〜しない」という要件は、設定のキーではなく「外から見て何が応答するか」で確かめる（`server/tools/verify.sh`）。生成された設定ファイルの既定値（listeners など）も読む
- 2026-12-05 PM-20261205-3：Matrix の API をスクリプトで続けて呼ぶときは、429（回数制限）を `retry_after_ms` だけ待ってやり直す。制限は緩めない
