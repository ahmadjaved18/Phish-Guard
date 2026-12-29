"""Paths, constants and defaults. Everything else reads from here."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUTPUTS_DIR = ROOT / "outputs"
MODELS_DIR = OUTPUTS_DIR / "models"
FIGURES_DIR = OUTPUTS_DIR / "figures"
DATA_DIR = ROOT / "data"
DASHBOARD_DIR = ROOT / "dashboard"

VAR_DIR = Path(os.environ.get("PHISHGUARD_VAR_DIR", str(ROOT / "var")))
DB_PATH = Path(os.environ.get("PHISHGUARD_DB", str(VAR_DIR / "phishguard.db")))

# Fusion weight chosen on validation in the notebook (w = 0.80).
W_TEXT = 0.80
MODEL_VERSION = "phishguard-1.0 | text LR + URL XGBoost | w=0.80"

DEFAULT_THRESHOLD = 0.50
DEFAULT_QUARANTINE_THRESHOLD = 0.75
DEFAULT_MODE = "monitor"
MODES = ("monitor", "warn", "quarantine")

# Host headers the service answers to. Anything else is rejected (blocks DNS rebinding).
ALLOWED_HOSTS = ["127.0.0.1", "localhost"]

# Validated FPR <= 1% operating point reported in the notebook (no retraining).
PRESET_THRESHOLD_LOW_FPR = 0.62

# Tuning knobs reported in the UI / report.
TEST_RECALL = 0.9732234809474768
TEST_FPR = 0.02263374485596708

SOURCES = ("extension", "extension-popup", "dashboard-scan", "seed", "api")
SOURCE_SET = set(SOURCES)

MAX_LINKS_PER_EMAIL = 25
