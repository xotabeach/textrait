#!/bin/bash
cd "$(dirname "$0")"

PORT=8080
TEXT="${1:-MIKU}"
ROWS="${2:-25}"
FIT="${3:-crop}"
IMAGE="${4:-miku.png}"
ENCODED_TEXT=$(python3 -c "import urllib.parse, sys; print(urllib.parse.quote(sys.argv[1]))" "$TEXT")
ENCODED_IMAGE=$(python3 -c "import urllib.parse, sys; print(urllib.parse.quote(sys.argv[1]))" "$IMAGE")

# Если с прошлого запуска остался висеть сервер на этом порту (например, окно
# терминала закрыли крестиком, а не Ctrl+C) — гасим его перед стартом нового.
EXISTING_PID=$(lsof -ti tcp:"$PORT" 2>/dev/null)
if [ -n "$EXISTING_PID" ]; then
    kill $EXISTING_PID 2>/dev/null
    sleep 0.5
fi

python3 -m http.server "$PORT" &
SERVER_PID=$!
trap 'kill "$SERVER_PID" 2>/dev/null' EXIT

sleep 1
open "http://localhost:$PORT/index.html?text=$ENCODED_TEXT&rows=$ROWS&fit=$FIT&image=$ENCODED_IMAGE"

echo "Сервер запущен (PID $SERVER_PID). Закрой это окно, чтобы остановить."
wait "$SERVER_PID"
