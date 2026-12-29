@echo off
setlocal
cd /d "%~dp0"
title PhishGuard - Install

if exist ".venv\Scripts\python.exe" (
    echo [PhishGuard] Existing .venv found.
) else (
    echo [PhishGuard] Creating .venv ...
    where py >nul 2>nul
    if not errorlevel 1 (
        py -3.14 -m venv .venv >nul 2>nul
        if not exist ".venv\Scripts\python.exe" py -3 -m venv .venv
    ) else (
        python -m venv .venv
    )
    if not exist ".venv\Scripts\python.exe" (
        echo.
        echo [ERROR] Could not create .venv. Install Python 3.14 from python.org with "Add python.exe to PATH" checked, then run this file again.
        pause
        exit /b 1
    )
)

echo [PhishGuard] Installing requirements ...
".venv\Scripts\python.exe" -m pip install --disable-pip-version-check -r requirements.txt
if errorlevel 1 (
    echo.
    echo [ERROR] pip install failed. Check your internet connection and try again.
    pause
    exit /b 1
)

echo.
echo [PhishGuard] Install complete. Run launcher.bat to start PhishGuard.
pause
endlocal
