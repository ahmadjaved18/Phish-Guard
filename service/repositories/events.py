"""Events repository: insert, list/filter, get, review, stats helpers."""
import json

from .. import db

_COLUMNS = (
    "ts", "source", "kind", "subject", "sender", "department", "snippet", "body", "url",
    "links_json", "p_text", "p_url", "risk", "action", "suggested_action", "status", "mode",
    "threshold", "threshold_q", "reasons_json", "demo", "meta_json",
)

_SORT = {
    "ts_desc": "ts DESC, id DESC",
    "ts_asc": "ts ASC, id ASC",
    "risk_desc": "risk DESC, id DESC",
    "risk_asc": "risk ASC, id ASC",
}


def _loads(value, default):
    if not value:
        return default
    try:
        return json.loads(value)
    except (TypeError, ValueError):
        return default


def row_to_event(row, include_body: bool = True) -> dict:
    d = dict(row)
    out = {
        "id": d["id"],
        "ts": d["ts"],
        "source": d["source"],
        "kind": d["kind"],
        "subject": d["subject"],
        "sender": d["sender"],
        "department": d["department"],
        "snippet": d["snippet"],
        "url": d["url"],
        "p_text": d["p_text"],
        "p_url": d["p_url"],
        "risk": d["risk"],
        "score_pct": int(round((d["risk"] or 0.0) * 100)),
        "action": d["action"],
        "suggested_action": d["suggested_action"],
        "status": d["status"],
        "mode": d["mode"],
        "threshold": d["threshold"],
        "threshold_q": d["threshold_q"],
        "links": _loads(d.get("links_json"), []),
        "reasons": _loads(d.get("reasons_json"), {}),
        "demo": bool(d.get("demo")),
        "meta": _loads(d.get("meta_json"), {}),
    }
    if include_body:
        out["body"] = d.get("body")
    return out


def insert_event(data: dict) -> dict:
    payload = {k: data.get(k) for k in _COLUMNS}
    payload["ts"] = payload["ts"] or db.now_iso()
    payload["demo"] = int(bool(payload["demo"]))
    placeholders = ", ".join("?" for _ in _COLUMNS)
    with db.get_conn() as conn:
        cur = conn.execute(
            f"INSERT INTO events ({', '.join(_COLUMNS)}) VALUES ({placeholders})",
            [payload[k] for k in _COLUMNS],
        )
        event_id = cur.lastrowid
    return get_event(event_id)


def get_event(event_id: int, include_body: bool = True) -> dict | None:
    with db.get_conn() as conn:
        row = conn.execute("SELECT * FROM events WHERE id = ?", (event_id,)).fetchone()
        if row is None:
            return None
        fb = conn.execute("SELECT COUNT(*) FROM feedback WHERE event_id = ?", (event_id,)).fetchone()[0]
        admin = conn.execute(
            "SELECT id, status, verdict, note, reviewed_at FROM feedback WHERE event_id = ? AND source = 'admin' ORDER BY id DESC LIMIT 1",
            (event_id,),
        ).fetchone()
    event = row_to_event(row, include_body=include_body)
    event["feedback_count"] = int(fb)
    event["review"] = dict(admin) if admin else None
    return event


def list_events(
    *, action=None, status=None, source=None, kind=None, q=None, date_from=None, date_to=None,
    min_risk=None, max_risk=None, sort="ts_desc", limit=50, offset=0,
) -> tuple[int, list[dict]]:
    where, params = [], []
    for col, val in (("action", action), ("status", status), ("source", source), ("kind", kind)):
        if val:
            where.append(f"{col} = ?")
            params.append(val)
    if min_risk is not None:
        where.append("risk >= ?")
        params.append(float(min_risk))
    if max_risk is not None:
        where.append("risk <= ?")
        params.append(float(max_risk))
    if q:
        like = f"%{q}%"
        where.append("(subject LIKE ? OR sender LIKE ? OR url LIKE ? OR snippet LIKE ? OR department LIKE ?)")
        params += [like] * 5
    if date_from:
        where.append("substr(ts, 1, 10) >= ?")
        params.append(date_from)
    if date_to:
        where.append("substr(ts, 1, 10) <= ?")
        params.append(date_to)
    clause = f"WHERE {' AND '.join(where)}" if where else ""
    order = _SORT.get(sort, _SORT["ts_desc"])
    with db.get_conn() as conn:
        total = conn.execute(f"SELECT COUNT(*) FROM events {clause}", params).fetchone()[0]
        rows = conn.execute(
            f"SELECT * FROM events {clause} ORDER BY {order} LIMIT ? OFFSET ?",
            params + [limit, offset],
        ).fetchall()
    return int(total), [row_to_event(r, include_body=False) for r in rows]


def set_status(event_id: int, status: str) -> None:
    with db.get_conn() as conn:
        conn.execute("UPDATE events SET status = ? WHERE id = ?", (status, event_id))


def events_since(date_from: str) -> list[dict]:
    """Compact rows for dashboard statistics (no body, no body-sized fields)."""
    with db.get_conn() as conn:
        rows = conn.execute(
            "SELECT id, ts, source, kind, subject, sender, department, snippet, url, links_json, risk, action, "
            "suggested_action, status, demo FROM events WHERE substr(ts, 1, 10) >= ? ORDER BY ts ASC",
            (date_from,),
        ).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["links"] = _loads(d.pop("links_json"), [])
        out.append(d)
    return out


def count_events() -> int:
    with db.get_conn() as conn:
        return int(conn.execute("SELECT COUNT(*) FROM events").fetchone()[0])


def table_counts() -> dict:
    with db.get_conn() as conn:
        one = lambda sql: int(conn.execute(sql).fetchone()[0])
        return {
            "events": one("SELECT COUNT(*) FROM events"),
            "events_url": one("SELECT COUNT(*) FROM events WHERE kind = 'url'"),
            "events_email": one("SELECT COUNT(*) FROM events WHERE kind = 'email'"),
            "demo_events": one("SELECT COUNT(*) FROM events WHERE demo = 1"),
            "quarantined": one("SELECT COUNT(*) FROM events WHERE status = 'quarantined'"),
            "confirmed_phishing": one("SELECT COUNT(*) FROM events WHERE status = 'confirmed_phishing'"),
            "released_safe": one("SELECT COUNT(*) FROM events WHERE status = 'released_safe'"),
            "feedback": one("SELECT COUNT(*) FROM feedback"),
            "feedback_pending": one("SELECT COUNT(*) FROM feedback WHERE status = 'pending'"),
        }


def purge_events() -> int:
    with db.get_conn() as conn:
        cur = conn.execute("DELETE FROM events")
        return int(cur.rowcount)
