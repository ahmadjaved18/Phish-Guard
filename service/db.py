"""SQLite storage: one file (var/phishguard.db), stdlib sqlite3, no migrations."""
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone

from . import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    source TEXT NOT NULL,
    kind TEXT NOT NULL,
    subject TEXT,
    sender TEXT,
    department TEXT,
    snippet TEXT,
    body TEXT,
    url TEXT,
    links_json TEXT,
    p_text REAL,
    p_url REAL,
    risk REAL NOT NULL,
    action TEXT NOT NULL,
    suggested_action TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new',
    mode TEXT NOT NULL,
    threshold REAL NOT NULL,
    threshold_q REAL NOT NULL,
    reasons_json TEXT,
    demo INTEGER NOT NULL DEFAULT 0,
    meta_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts);
CREATE INDEX IF NOT EXISTS idx_events_status ON events(status);
CREATE INDEX IF NOT EXISTS idx_events_action ON events(action);

CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    event_id INTEGER,
    source TEXT,
    verdict TEXT,
    note TEXT,
    url TEXT,
    snippet TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_feedback_status ON feedback(status);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def connect() -> sqlite3.Connection:
    config.DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(config.DB_PATH), timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    return conn


@contextmanager
def get_conn():
    conn = connect()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript(SCHEMA)
        conn.executemany(
            "INSERT OR IGNORE INTO settings(key, value) VALUES (?, ?)",
            [
                ("mode", config.DEFAULT_MODE),
                ("threshold", str(config.DEFAULT_THRESHOLD)),
                ("quarantine_threshold", str(config.DEFAULT_QUARANTINE_THRESHOLD)),
            ],
        )
