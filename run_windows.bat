@echo off
cd /d "%~dp0"

set PORT=8080
set TEXT=%1
if "%TEXT%"=="" set TEXT=MIKU
set ROWS=%2
if "%ROWS%"=="" set ROWS=25
set FIT=%3
if "%FIT%"=="" set FIT=crop
set IMAGE=%4
if "%IMAGE%"=="" set IMAGE=miku.png

REM Если с прошлого запуска остался висеть сервер на этом порту — гасим его.
for /f "tokens=5" %%p in ('netstat -ano ^| findstr :%PORT% ^| findstr LISTENING') do (
    taskkill /F /PID %%p >nul 2>nul
)

where python >nul 2>nul
if %errorlevel%==0 (
    start "wallpaper server" python -m http.server %PORT%
) else (
    start "wallpaper server" py -m http.server %PORT%
)

timeout /t 1 /nobreak >nul
start "" "http://localhost:%PORT%/index.html?text=%TEXT%&rows=%ROWS%&fit=%FIT%&image=%IMAGE%"

echo Сервер запущен в отдельном окне. Закрой его, чтобы остановить.
pause
