#!/bin/bash
cd "$(dirname "$0")"

PORT=8080
TEXT="${1:-MIKU}"
ENCODED_TEXT=$(python3 -c "import urllib.parse, sys; print(urllib.parse.quote(sys.argv[1]))" "$TEXT")

python3 -m http.server "$PORT" &
SERVER_PID=$!

sleep 1
open "http://localhost:$PORT/index.html?text=$ENCODED_TEXT"

echo "Сервер запущен (PID $SERVER_PID). Закрой это окно, чтобы остановить."
wait "$SERVER_PID"
