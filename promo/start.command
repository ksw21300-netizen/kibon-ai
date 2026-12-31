#!/bin/bash
# NOVIS PROMO — macOS/Linux 원클릭 실행
set -e
cd "$(dirname "$0")"

if ! command -v pnpm >/dev/null 2>&1; then
  echo "pnpm이 필요합니다. 먼저 'npm install -g pnpm' 을 실행하세요."
  read -r -p "Enter를 누르면 종료합니다..." _
  exit 1
fi

if [ ! -d node_modules ] || [ ! -d apps/web/node_modules ]; then
  echo "의존성을 설치합니다..."
  pnpm install
fi

echo "NOVIS PROMO를 http://localhost:3210 에서 시작합니다. (중지: Ctrl+C)"
( sleep 4; open http://localhost:3210 2>/dev/null || xdg-open http://localhost:3210 2>/dev/null || true ) &
pnpm dev
