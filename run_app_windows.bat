@echo off
cd /d "%~dp0electron-app"

if not exist node_modules (
    echo Первый запуск - ставим зависимости, может занять минуту...
    call npm install
)

if not exist node_modules\electron-as-wallpaper (
    echo Ставим electron-as-wallpaper - нужен, чтобы обои приклеивались за иконки рабочего стола.
    echo Требует Rust ^(rustup.rs^). Если не получится - обои всё равно запустятся, просто без приклеивания.
    call npm install electron-as-wallpaper
)

call npm start
