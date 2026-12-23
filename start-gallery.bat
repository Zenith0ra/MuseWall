@echo off
chcp 65001 >nul
cd /d "%~dp0"

curl.exe -sf --max-time 1 http://127.0.0.1:3845/api/bootstrap >nul 2>&1
if %errorlevel% equ 0 (
    echo MuseWall 已在运行中，已直接为你打开网页。
    start "" "http://localhost:3845"
    timeout /t 2 >nul
    exit /b 0
)

echo Starting MuseWall Gallery...
start "" "http://localhost:3845"
node server/index.mjs
pause
