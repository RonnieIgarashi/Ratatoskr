#!/usr/bin/env bash
# 起動したサーバーを「外から見た応答」で確かめる（PM-20261205-2）。
# 使い方：bash server/tools/verify.sh [ベースURL]
set -u
BASE="${1:-http://127.0.0.1:8008}"
fail=0
check() { if [ "$2" = "$3" ]; then echo "OK   $1"; else echo "NG   $1（期待 $3／実際 $2）"; fail=1; fi; }

code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/_matrix/client/versions")
check "クライアント API が応答する" "$code" "200"

code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/_matrix/federation/v1/version")
[ "$code" = "200" ] && code="200（開いている）" || code="閉じている"
check "R-02 連携用の窓口（federation API）が閉じている" "$code" "閉じている"

flows=$(curl -s -X POST "$BASE/_matrix/client/v3/register" -H 'Content-Type: application/json' -d '{"username":"verify-probe","password":"x"}')
echo "$flows" | grep -q 'm.login.registration_token' && got="トークン必須" || got="$flows"
check "R-01 登録には紹介トークンが必須" "$got" "トークン必須"

exit $fail
