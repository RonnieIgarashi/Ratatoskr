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

ログインは当面パスワード。passkey は第1段階（docs/DECISIONS.md D-05）。

## Ratatoskr として必ず入れる設定

`synapse/homeserver.overrides.yaml` を参照。要件との対応：

| 設定 | 要件 |
|------|------|
| `federation_domain_whitelist: []` ほか | R-02 外部と連携しない |
| `encryption_enabled_by_default_for_room_type: all` | R-03 新しい部屋は必ず暗号化 |
| `registration_requires_token: true` | R-01 紹介リンク（登録トークン）がないと登録できない |
| `url_preview_enabled: false`、`report_stats: false` | R-15 外部に情報を出さない |
