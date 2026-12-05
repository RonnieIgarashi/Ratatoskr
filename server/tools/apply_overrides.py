"""生成された homeserver.yaml に、Ratatoskr の必須設定（homeserver.overrides.yaml）を反映する。

Synapse のコンテナの中で動かす（PyYAML がコンテナに入っているため、手元に何も入れなくてよい）：
  docker compose run --rm --no-deps --entrypoint python -v ./tools:/tools synapse /tools/apply_overrides.py

- 上書きはトップレベルのキー単位（database などは丸ごと置き換える）
- データベースのパスワードは環境変数 POSTGRES_PASSWORD から入れる（ファイルには書かない）
- 何度実行しても同じ結果になる
"""
import os
import sys

import yaml

HS = '/data/homeserver.yaml'
OV = '/data/homeserver.overrides.yaml'


def main() -> int:
    password = os.environ.get('POSTGRES_PASSWORD')
    if not password:
        print('POSTGRES_PASSWORD がありません（server/.env を確認）', file=sys.stderr)
        return 1
    with open(HS, encoding='utf-8') as f:
        hs = yaml.safe_load(f)
    with open(OV, encoding='utf-8') as f:
        ov = yaml.safe_load(f)

    for key, value in ov.items():
        hs[key] = value
    hs['database']['args']['password'] = password

    with open(HS, 'w', encoding='utf-8') as f:
        yaml.safe_dump(hs, f, allow_unicode=True, sort_keys=False)
    print('反映しました：' + ', '.join(ov.keys()))
    return 0


if __name__ == '__main__':
    sys.exit(main())
