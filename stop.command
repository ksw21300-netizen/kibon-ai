#!/bin/bash
# Kibon Chat 서버 끄기
cd "$(dirname "$0")" || exit 1

PIDS=$(lsof -ti tcp:3000 -sTCP:LISTEN 2>/dev/null)
if [ -z "$PIDS" ]; then
  echo "Kibon Chat 서버가 실행 중이 아닙니다."
else
  echo "$PIDS" | xargs kill 2>/dev/null
  echo "Kibon Chat 서버를 껐습니다."
fi
rm -f data/server.pid
