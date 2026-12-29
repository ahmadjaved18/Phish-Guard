"""Feedback repository: pending reports, admin verification, export, purge."""
from .. import db

_STATUS_FILTER = {
    "pending": "status = 'pending'",
    "verified": "status IN ('verified_phishing', 'verified_safe')",
    "rejected": "status = 'rejected'",
}
_DECISION_STATUS = {
    "verify_phishing": "verified_phishing",
    "verify_safe": "verified_safe",
    "reject": "rejected",
}


def get_feedback(feedback_id: int) -> dict | None:
    with db.get_conn() as conn:
        row = conn.execute("SELECT * FROM feedback WHERE id = ?", (feedback_id,)).fetchone()
    return dict(row) if row else None


def create_feedback(*, event_id, source, verdict, note, url, snippet) -> dict:
    with db.get_conn() as conn:
        cur = conn.execute(
            "INSERT INTO feedback (ts, event_id, source, verdict, note, url, snippet, status, reviewed_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', NULL)",
            (db.now_iso(), event_id, source, verdict, note, url, snippet),
        )
        feedback_id = cur.lastrowid
    return get_feedback(feedback_id)


def counts() -> dict:
    with db.get_conn() as conn:
        rows = conn.execute("SELECT status, COUNT(*) AS n FROM feedback GROUP BY status").fetchall()
    by = {r["status"]: int(r["n"]) for r in rows}
    return {
        "pending": by.get("pending", 0),
        "verified": by.get("verified_phishing", 0) + by.get("verified_safe", 0),
        "rejected": by.get("rejected", 0),
    }


def list_feedback(status: str | None = None, limit: int = 200, offset: int = 0) -> tuple[int, list[dict]]:
    clause = f"WHERE {_STATUS_FILTER[status]}" if status in _STATUS_FILTER else ""
    with db.get_conn() as conn:
        total = conn.execute(f"SELECT COUNT(*) FROM feedback {clause}").fetchone()[0]
        rows = conn.execute(
            f"SELECT * FROM feedback {clause} ORDER BY id DESC LIMIT ? OFFSET ?", (limit, offset)
        ).fetchall()
    return int(total), [dict(r) for r in rows]


def set_decision(feedback_id: int, decision: str) -> dict | None:
    status = _DECISION_STATUS[decision]
    with db.get_conn() as conn:
        conn.execute(
            "UPDATE feedback SET status = ?, reviewed_at = ? WHERE id = ?",
            (status, db.now_iso(), feedback_id),
        )
    return get_feedback(feedback_id)


def upsert_admin_verified(event: dict, decision: str, note: str | None) -> dict:
    """Reviewing a quarantine item writes one verified feedback row per event (source='admin')."""
    status = "verified_phishing" if decision == "confirm_phishing" else "verified_safe"
    verdict = "report_phishing" if decision == "confirm_phishing" else "not_phishing"
    url = event.get("url") or next((l.get("url") for l in event.get("links") or [] if l.get("url")), None)
    now = db.now_iso()
    with db.get_conn() as conn:
        existing = conn.execute(
            "SELECT id FROM feedback WHERE event_id = ? AND source = 'admin' ORDER BY id DESC LIMIT 1",
            (event["id"],),
        ).fetchone()
        if existing:
            conn.execute(
                "UPDATE feedback SET verdict = ?, note = ?, url = ?, snippet = ?, status = ?, reviewed_at = ? WHERE id = ?",
                (verdict, note, url, event.get("snippet"), status, now, existing["id"]),
            )
            feedback_id = existing["id"]
        else:
            cur = conn.execute(
                "INSERT INTO feedback (ts, event_id, source, verdict, note, url, snippet, status, reviewed_at) "
                "VALUES (?, ?, 'admin', ?, ?, ?, ?, ?, ?)",
                (now, event["id"], verdict, note, url, event.get("snippet"), status, now),
            )
            feedback_id = cur.lastrowid
    return get_feedback(feedback_id)


def export_verified() -> list[dict]:
    with db.get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM feedback WHERE status IN ('verified_phishing', 'verified_safe') ORDER BY id ASC"
        ).fetchall()
    return [dict(r) for r in rows]


def purge_feedback() -> int:
    with db.get_conn() as conn:
        cur = conn.execute("DELETE FROM feedback")
        return int(cur.rowcount)
