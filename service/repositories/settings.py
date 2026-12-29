"""Key-value settings repository (mode, threshold, quarantine_threshold)."""
from .. import config, db

_KEYS = ("mode", "threshold", "quarantine_threshold")


def get_settings() -> dict:
    with db.get_conn() as conn:
        rows = conn.execute("SELECT key, value FROM settings").fetchall()
    raw = {r["key"]: r["value"] for r in rows}
    try:
        mode = raw.get("mode", config.DEFAULT_MODE)
        threshold = float(raw.get("threshold", config.DEFAULT_THRESHOLD))
        threshold_q = float(raw.get("quarantine_threshold", config.DEFAULT_QUARANTINE_THRESHOLD))
    except (TypeError, ValueError):
        mode, threshold, threshold_q = config.DEFAULT_MODE, config.DEFAULT_THRESHOLD, config.DEFAULT_QUARANTINE_THRESHOLD
    if mode not in config.MODES:
        mode = config.DEFAULT_MODE
    return {"mode": mode, "threshold": threshold, "quarantine_threshold": threshold_q}


def update_settings(patch: dict) -> dict:
    current = get_settings()
    merged = dict(current)
    for key in _KEYS:
        if key in patch and patch[key] is not None:
            merged[key] = patch[key]
    if merged["mode"] not in config.MODES:
        raise ValueError(f"mode must be one of {', '.join(config.MODES)}")
    for key in ("threshold", "quarantine_threshold"):
        val = float(merged[key])
        if not (0.01 <= val <= 0.99):
            raise ValueError(f"{key} must be between 0.01 and 0.99")
        merged[key] = val
    if merged["threshold"] >= merged["quarantine_threshold"]:
        raise ValueError("threshold must be lower than quarantine_threshold")
    with db.get_conn() as conn:
        conn.executemany(
            "INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [(k, str(merged[k])) for k in _KEYS],
        )
    return get_settings()
