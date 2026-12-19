#!/bin/bash
# Claude 계정 관리: list | save | add (다른 계정으로 로그인해서 저장) | use <email>
# use 는 서버를 거친다: 계정을 바꾼 뒤 한도에 걸려 멈춘 세션들에게 이어서 하라고 알려 준다.
cd "$(dirname "$(readlink -f "$0")")" || exit 1
if [ "$1" = "use" ] && [ -n "$2" ]; then
  url="http://$(tailscale ip -4 | head -1):8780/api/account"
  body=$(python3 -c 'import json,sys; print(json.dumps({"email": sys.argv[1]}))' "$2")
  out=$(curl -s -m 60 -H 'X-Office: 1' -H 'Content-Type: application/json' -d "$body" "$url") && [ -n "$out" ] && { echo "$out"; case "$out" in *'"ok": true'*) exit 0;; *) exit 1;; esac; }
  # an unanswered request may still have switched: do not switch a second time behind the server's back
  if curl -s -m 3 -o /dev/null "http://$(tailscale ip -4 | head -1):8780/"; then echo "server did not answer the switch; check: ./account.sh list" >&2; exit 1; fi
  echo "server is down, switching without resuming sessions" >&2
fi
exec python3 -m office.accounts "$@"
