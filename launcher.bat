@echo off
setlocal
cd /d "%~dp0"
title PhishGuard Service

if not exist ".venv\Scripts\python.exe" (
    echo [PhishGuard] .venv not found. Run install.bat first.
    pause
    exit /b 1
)

echo [PhishGuard] Starting service at http://127.0.0.1:8000 ...
echo [PhishGuard] Dashboard opens in your browser. Keep this window open; press Ctrl+C to stop.
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process 'http://127.0.0.1:8000/'"
".venv\Scripts\python.exe" -m uvicorn service.main:app --host 127.0.0.1 --port 8000
if errorlevel 1 (
    echo.
    echo [PhishGuard] Service stopped with an error. Is port 8000 already in use?
    pause
)
endlocal
