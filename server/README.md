# server — Matrix ホームサーバー（開発用）

ローカルの Docker で Synapse と PostgreSQL を動かす。第0段階で「Matrix を小さく立てて触る」ためのもの。
本番（AWS）の構成は第1段階で `infra/` に作る。

## 立て方

```bash
cd server
cp .env.example .env            # パスワードを書き換える（.env はコミットしない）

# 1. Synapse の設定を生成する（server/synapse/ に homeserver.yaml と署名鍵ができる。どちらもコミットしない）
docker run --rm -v "$(pwd)/synapse:/data" \
  -e SYNAPSE_SERVER_NAME=ratatoskr.local -e SYNAPSE_REPORT_STATS=no \
  matrixdotorg/synapse:v1.120.0 generate

# 2. 生成された homeserver.yaml に、homeserver.overrides.yaml の内容を反映する
MSYS_NO_PATHCONV=1 docker compose run --rm --no-deps --entrypoint python   -v "$(pwd -W)/tools:/tools" synapse /tools/apply_overrides.py   # Git Bash の場合。Linux/Mac は $(pwd)

# 3. 起動して、外から見た応答を確かめる
docker compose up -d
bash tools/verify.sh
# → Synapse  http://127.0.0.1:8008/（127.0.0.1 だけ。外からは見えない）
# → Element  http://localhost:5821/（試用の画面。第1段階で自前の PWA に置き換える）

# 4. 初期ユーザーを作る（パスワードは data/initial-credentials.txt に書かれる。コミットしない）
python tools/create_initial_users.py
```

## 初期ユーザー（第0段階）

| ユーザー | 用途 |
|---------|------|
| `@rata-admin:ratatoskr.local` | メンテ用の管理者。管理 API（`/_synapse/admin`）を使える。ふだんの会話には使わない |
| `@testuser:ratatoskr.local` | 動作確認用（表示名 TestUser） |
| `@ronnie:ratatoskr.local` | Ronnie がふだん使う |

ログインは当面パスワード（D-05）。passkey でのログインは関所で試せる（下）。

## 関所（gate）を試す（D-07・D-08）

```bash
# server/.env に RATA_JWT_SECRET を書いてから（.env.example を参照）、Synapse に反映して再起動
MSYS_NO_PATHCONV=1 docker compose run --rm --no-deps --entrypoint python -v "$(pwd -W)/tools:/tools" synapse /tools/apply_overrides.py
docker compose up -d

cd ..
npm run gate                                   # → http://localhost:5822/gate.html
npm run gate:invite -- ronnie --out server/data/enroll-ronnie.txt   # passkey の登録用 URL（24時間・1回限り）
npm run gate:invite -- --new ronnie --out server/data/join.txt     # ronnie からの紹介リンク（72時間・1回限り。新しい人が参加する）
npm run gate:e2e                               # 通しテスト（仮の passkey で、登録〜署名つき送信〜拒否まで）
```

- 登録用 URL を開いて「passkey を登録」→「passkey でログイン」→ 部屋を選んで「署名して送る」
- 関所の記録（passkey・端末の公開鍵・登録コードの要約）は `server/data/gate.json`（コミットしない）

## Ratatoskr として必ず入れる設定

`synapse/homeserver.overrides.yaml` を参照。要件との対応：

| 設定 | 要件 |
|------|------|
| `federation_domain_whitelist: []` ほか | R-02 外部と連携しない |
| `encryption_enabled_by_default_for_room_type: all` | R-03 新しい部屋は必ず暗号化 |
| `registration_requires_token: true` | R-01 紹介リンク（登録トークン）がないと登録できない |
| `url_preview_enabled: false`、`report_stats: false` | R-15 外部に情報を出さない |
