@echo off
cd /d "%~dp0"

set PORT=8080
set TEXT=%1
if "%TEXT%"=="" set TEXT=MIKU

where python >nul 2>nul
if %errorlevel%==0 (
    start "wallpaper server" python -m http.server %PORT%
) else (
    start "wallpaper server" py -m http.server %PORT%
)

timeout /t 1 /nobreak >nul
start "" "http://localhost:%PORT%/index.html?text=%TEXT%"

echo Сервер запущен в отдельном окне. Закрой его, чтобы остановить.
pause
