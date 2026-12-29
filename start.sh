#!/usr/bin/env sh
# Set up PhishGuard on first run, then start it. Linux and macOS; on Windows use install.bat and launcher.bat.
set -e
cd "$(dirname "$0")"

if [ ! -x .venv/bin/python ]; then
    echo "[PhishGuard] Creating .venv ..."
    "${PYTHON:-python3}" -m venv .venv
fi
if ! cmp -s requirements.txt .venv/installed-requirements.txt; then
    echo "[PhishGuard] Installing requirements ..."
    .venv/bin/python -m pip install --disable-pip-version-check -r requirements.txt
    cp requirements.txt .venv/installed-requirements.txt
fi

echo "[PhishGuard] Dashboard: http://127.0.0.1:8000  (press Ctrl+C to stop)"
exec .venv/bin/python -m uvicorn service.main:app --host 127.0.0.1 --port 8000
