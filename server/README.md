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

# 3. 起動
docker compose up -d
# → http://127.0.0.1:8008/ で待ち受け（127.0.0.1 だけ。外からは見えない）
```

## Ratatoskr として必ず入れる設定

`synapse/homeserver.overrides.yaml` を参照。要件との対応：

| 設定 | 要件 |
|------|------|
| `federation_domain_whitelist: []` ほか | R-02 外部と連携しない |
| `encryption_enabled_by_default_for_room_type: all` | R-03 新しい部屋は必ず暗号化 |
| `registration_requires_token: true` | R-01 紹介リンク（登録トークン）がないと登録できない |
| `url_preview_enabled: false`、`report_stats: false` | R-15 外部に情報を出さない |
