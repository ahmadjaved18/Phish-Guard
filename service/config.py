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
# The demo database is part of the repository and is only read. Scans go into a private copy of it, which Git ignores.
DEMO_DB = VAR_DIR / "phishguard.db"
DB_PATH = Path(os.environ.get("PHISHGUARD_DB", str(VAR_DIR / "local.db")))
COPY_DEMO = "PHISHGUARD_DB" not in os.environ

# Fusion weight chosen on validation in the notebook (w = 0.80).
W_TEXT = 0.80

# Which model scores clicked links: "v2" (outputs/url_v2_metrics.json) or "v1", the original submission.
URL_MODEL = os.environ.get("PHISHGUARD_URL_MODEL", "v2")
# Which model reads email text: "v2" (outputs/email_generalisation.json) or "v1", the original submission.
TEXT_MODEL = os.environ.get("PHISHGUARD_TEXT_MODEL", "v2")
MODEL_VERSION = f"phishguard-2.0 | text LR {TEXT_MODEL} + URL XGBoost {URL_MODEL} | w=0.80"

# An email that links to a lookalike of a known brand scores at least this much, however harmless its text reads.
LOOKALIKE_EMAIL_FLOOR = 0.90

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
