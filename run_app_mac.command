#!/bin/bash
cd "$(dirname "$0")/electron-app"

if [ ! -d node_modules ]; then
    echo "Первый запуск — ставим зависимости (может занять минуту)..."
    npm install
fi

npm start
