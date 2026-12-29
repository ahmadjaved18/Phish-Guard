# PhishGuard — AI-Based Phishing Detection System (AI course project)

**Course:** Artificial Intelligence · **6th Semester (3M)** · **Group 3**

| # | Name | Roll No |
|---|---|---|
| 1 | Mashhood Khan | S24BSEEN1M01145 |
| 2 | Ahmad Javed | S24BSEEN1M01140 |
| 3 | Abdul Moeez Mughal | S24BSEEN1M01152 |
| 4 | Muhammad Irfan | S24BSEEN1M01128 |
| 5 | Muhammad Arsalan Khalid | S24BSEEN1M01147 |

**Final report:** [`report.md`](report.md) — problem, datasets, methodology, results, system implementation, deviations from the proposal, limitations and future work.

## What is in this project

| Path | Description |
|---|---|
| `report.md` | Final project report (Group 3) |
| `README.md` | This file — setup and run instructions |
| `install.bat` | Windows one-click setup: creates `.venv` (if missing) and installs `requirements.txt` |
| `launcher.bat` | Windows one-click start: launches the service and opens the dashboard in the browser |
| `requirements.txt` | Pinned Python packages for `.venv` (base ML + fastapi/uvicorn) |
| `service/` | FastAPI model service: hard-ported ML (`ml/`), SQLite repositories (`repositories/`), API routers (`routers/`), static dashboard mount |
| `dashboard/` | "Signal Room" admin dashboard — vanilla ES modules, hand-written CSS, inline SVG charts, self-hosted fonts (no npm/CDN/build step) |
| `extension/` | Chrome/Edge Manifest V3 extension — service worker, link guard, warning/blocked page, popup scanner, options, generated icons |
| `outputs/` | Verified model artifacts: `models/` (joblib + `url_features.json`), `metrics.json`, results tables, explanation examples, figures |
| `notebooks/PhishGuard_Colab.ipynb` | Base ML pipeline notebook (email + URL + fusion + figures + zip) |
| `data/` | Cached public datasets: `Phishing_Email.csv`, `raw_data.csv`, `uci_phishing.csv`, `url_feature_extraction.py` (~67 MB; used by the notebook; the service only reads them, never writes) |
| `var/phishguard.db` | Included clean demo database (240 real-scored demo emails, 30 quarantined pending review, 0 feedback, phase `monitor`, thresholds 0.50 / 0.75) |

**Not included in the submission archive** (kept in the development workspace): `.venv/` (local virtual environment), `docs/` (working notes/plans), `scripts/` (development helpers: `seed_demo.py`, `verify_service.py`, `make_icons.py`, `build_notebook.py`, `run_notebook_local.py`), and the existing `outputs` zip archives.

## Run the system

**Windows quick start:** double-click **`install.bat`** once (creates `.venv` if needed and installs `requirements.txt`), then double-click **`launcher.bat`** (starts the service at `http://127.0.0.1:8000` and opens the dashboard in your browser). Keep the launcher window open while using PhishGuard; close it or press `Ctrl+C` to stop.

Manual start (PowerShell):

```powershell
# 1. start the local FastAPI service + dashboard (keep this terminal running)
.venv\Scripts\python.exe -m uvicorn service.main:app --host 127.0.0.1 --port 8000
#    dashboard → http://127.0.0.1:8000        API docs → http://127.0.0.1:8000/docs

# 2. browser extension: chrome://extensions (or edge://extensions) → enable Developer mode →
#    Load unpacked → select the extension/ folder → pin PhishGuard.
#    Click the icon for the popup (Link / Email scan) or right-click a link / selected text.
```

On a fresh machine without `.venv`, run `install.bat` (or manually `python -m venv .venv` then `.venv\Scripts\python.exe -m pip install -r requirements.txt`).

The pinned versions match the pickled models (Python 3.14, scikit-learn 1.10.0, xgboost 3.5.0, pandas 3.1.2, fastapi 0.168.4, uvicorn 0.58.0, ...). The service reads `outputs/` at runtime and never writes to it.

### Notes

- The service binds **127.0.0.1 only** and has no login (single-admin local prototype). The browser extension needs the service running on `http://127.0.0.1:8000`; if it is offline or slow (1.5 s timeout), the link guard **fails open** and normal browsing continues.
- Default phase is **monitor** (everything is scored and logged; links open normally). Switch phase (`monitor → warn → quarantine`) and thresholds in dashboard **Controls**; cached extension verdicts are revalidated against the active settings.
- **Known limitation:** the standalone URL model over-scores ordinary bare-domain links without `www.` (e.g. `discord.com` → 1.000 vs `www.discord.com` → 0.306) due to a `subdomain_count = 0` bias. Keep the phase in **monitor** for real browsing until the URL model is retrained/calibrated with modern legitimate URLs (see `report.md` §8).
- Feedback from the extension/warning page lands in dashboard **Reports** as pending; admin verification produces verified labels; **Controls → Export verified CSV** downloads only verified labels. Nothing retrains automatically.
- The included `var/phishguard.db` is a clean seeded demo database. Delete it while the service is stopped to reset to an empty database (the service recreates the schema on start), or use **Controls → Purge**.

## Base ML pipeline (notebook)

- **Colab:** upload `notebooks/PhishGuard_Colab.ipynb` at https://colab.research.google.com → `Runtime → Run all` (~1–2 min). It downloads the datasets itself and produces `outputs/` + `phishguard_outputs.zip`.
- **Local re-run (development workspace only, ~45 s):** `.venv\Scripts\python.exe scripts\run_notebook_local.py` (uses cached `data/`, rewrites `outputs/` + zip). Not needed to start the app.

## Status

Base pipeline done, verified locally and confirmed on Colab (identical numbers; 27 URL features including `@` symbol + IPv4): fused test accuracy **0.9753**, recall **0.9732**, FPR **0.0226**, ROC-AUC **0.9967** at threshold 0.50; FPR ≤ 1% operating point (threshold 0.62): recall 0.9372, FPR 0.0082.

**System layer built and verified:** FastAPI service on the same `.venv` with SQLite, 7-view Signal Room dashboard, MV3 browser extension (link guard, warning/blocked interstitial, popup scanner, options, context menus, feedback), deployment phases and verified-label CSV export. Verification: 103 service checks passed, dashboard + extension end-to-end walks passed with 0 console/page errors, clean 240-event demo DB.

**Deviations from the proposal** (different public datasets, DistilBERT skipped, FPR target missed at default threshold, verified-label export without automatic retraining, no mail-gateway/IMAP integration, URL-model bare-domain bias) are documented in `report.md` §8. Still deferred: optional webmail inject helper, DistilBERT, fresh PhishTank/OpenPhish + Tranco live features, attachments/multilingual/CNN.
