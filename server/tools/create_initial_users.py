"""開発用サーバーに初期ユーザーを作る（第0段階）。

- パスワードはここで乱数から作り、server/data/initial-credentials.txt に書く（.gitignore 済み。画面には出さない）
- すでにいるユーザーは作り直さない（パスワードも変えない）
- passkey でのログインは第1段階。それまではパスワードで試す（docs/DECISIONS.md）

使い方（server/ で）：python tools/create_initial_users.py
"""
import json
import secrets
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

BASE = 'http://127.0.0.1:8008'
SERVER = 'ratatoskr.local'
OUT = Path(__file__).resolve().parent.parent / 'data' / 'initial-credentials.txt'

USERS = [
    # (ユーザー名, 表示名, 管理者か)
    ('rata-admin', 'メンテ管理者', True),
    ('testuser', 'TestUser', False),
    ('ronnie', 'Ronnie', False),
]


def api(method: str, path: str, body: dict | None = None, token: str | None = None) -> dict:
    """Matrix の API を呼ぶ。回数制限（429）のときは、サーバーが示す時間だけ待って最大5回やり直す（PM-20261205-3）"""
    for _ in range(5):
        req = urllib.request.Request(BASE + path, method=method, data=json.dumps(body).encode() if body is not None else None)
        req.add_header('Content-Type', 'application/json')
        if token:
            req.add_header('Authorization', f'Bearer {token}')
        try:
            with urllib.request.urlopen(req) as res:
                return json.loads(res.read() or b'{}')
        except urllib.error.HTTPError as e:
            if e.code != 429:
                raise
            wait_ms = json.loads(e.read() or b'{}').get('retry_after_ms', 5000)
            time.sleep(wait_ms / 1000 + 0.5)
    raise RuntimeError(f'回数制限が続いたため中止：{path}')


def exists(user: str) -> bool:
    try:
        api('GET', f'/_matrix/client/v3/profile/@{user}:{SERVER}')
        return True
    except urllib.error.HTTPError as e:
        if e.code in (403, 404):
            return False
        raise


def main() -> int:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    lines = [] if not OUT.exists() else OUT.read_text(encoding='utf-8').splitlines()
    for user, display, admin in USERS:
        if exists(user):
            print(f'あり    @{user}:{SERVER}（作り直さない）')
            continue
        password = secrets.token_urlsafe(18)
        cmd = ['docker', 'compose', 'exec', '-T', 'synapse', 'register_new_matrix_user',
               '-c', '/data/homeserver.yaml', '-u', user, '-p', password,
               '--admin' if admin else '--no-admin', 'http://localhost:8008']
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode != 0:
            print(f'失敗    @{user}:{SERVER}\n{r.stderr.strip()}', file=sys.stderr)
            return 1
        login = api('POST', '/_matrix/client/v3/login', {
            'type': 'm.login.password', 'identifier': {'type': 'm.id.user', 'user': user},
            'password': password, 'initial_device_display_name': 'setup script'})
        token = login['access_token']
        api('PUT', f'/_matrix/client/v3/profile/@{user}:{SERVER}/displayname', {'displayname': display}, token)
        api('POST', '/_matrix/client/v3/logout', {}, token)  # 作業用のログインは残さない
        lines.append(f'@{user}:{SERVER}\t{display}\t{"管理者" if admin else "一般"}\tパスワード: {password}')
        print(f'作成    @{user}:{SERVER}（{display}{"・管理者" if admin else ""}）')
    OUT.write_text('\n'.join(lines) + '\n', encoding='utf-8')
    print(f'ログイン情報：{OUT}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
