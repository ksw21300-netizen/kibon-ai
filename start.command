#!/bin/bash
# Kibon Chat 실행 스크립트 (더블클릭으로 실행)
cd "$(dirname "$0")" || exit 1

PORT=3000

# Ollama 확인
if ! curl -s --max-time 2 http://localhost:11434/api/tags >/dev/null 2>&1; then
  echo "⚠️  Ollama가 실행 중이 아닙니다. Ollama 앱을 먼저 실행하면 로컬 모델을 쓸 수 있습니다."
fi

# 포트가 이미 사용 중이면 브라우저만 엽니다
if lsof -i tcp:$PORT -sTCP:LISTEN >/dev/null 2>&1; then
  echo "이미 Kibon Chat이 http://localhost:$PORT 에서 실행 중입니다. 브라우저를 엽니다."
  open "http://localhost:$PORT"
  exit 0
fi

# 처음 실행이거나 코드가 바뀌었으면 빌드
if [ ! -f ".next/BUILD_ID" ]; then
  echo "처음 실행이라 앱을 빌드합니다 (10~30초)…"
  npm run build || { echo "빌드 실패"; read -r -p "Enter를 누르면 닫힙니다…" _; exit 1; }
fi

mkdir -p data
nohup npm run start -- -p $PORT > data/server.log 2>&1 &
echo $! > data/server.pid

for i in 1 2 3 4 5 6 7 8 9 10; do
  if curl -s --max-time 1 "http://localhost:$PORT" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

open "http://localhost:$PORT"
echo ""
echo "✅ Kibon Chat 실행 중: http://localhost:$PORT"
echo "   끄려면 이 폴더의 stop.command 를 더블클릭하세요."
echo ""
