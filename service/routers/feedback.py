"""Feedback API: pending reports from users/extension, admin verification, verified CSV export."""
import csv
import io
from typing import Literal

from fastapi import APIRouter, HTTPException, Response

from ..repositories import events as events_repo
from ..repositories import feedback as feedback_repo
from ..schemas import FeedbackCreate, FeedbackPatch

router = APIRouter(prefix="/api/feedback", tags=["feedback"])


@router.post("", status_code=201)
def create_feedback(payload: FeedbackCreate):
    url = payload.url
    snippet = None
    if payload.event_id is not None:
        event = events_repo.get_event(payload.event_id)
        if event is None:
            raise HTTPException(status_code=404, detail="event not found")
        if not url:
            url = event.get("url") or next((l.get("url") for l in event.get("links") or [] if l.get("url")), None)
        snippet = event.get("snippet")
    row = feedback_repo.create_feedback(
        event_id=payload.event_id, source=payload.source, verdict=payload.verdict,
        note=payload.note, url=url, snippet=snippet,
    )
    return {"id": row["id"], "status": row["status"], "ts": row["ts"]}


@router.get("")
def list_feedback(status: Literal["pending", "verified", "rejected"] | None = None):
    total, items = feedback_repo.list_feedback(status)
    return {"total": total, "items": items, "counts": feedback_repo.counts()}


@router.get("/export.csv")
def export_csv():
    rows = feedback_repo.export_verified()
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    writer.writerow(["id", "ts", "event_id", "source", "verdict", "label", "status", "note", "url", "snippet", "reviewed_at"])
    for r in rows:
        label = 1 if r["status"] == "verified_phishing" else 0
        writer.writerow([r["id"], r["ts"], r["event_id"] or "", r["source"] or "", r["verdict"] or "", label,
                         r["status"], r["note"] or "", r["url"] or "", r["snippet"] or "", r["reviewed_at"] or ""])
    headers = {"Content-Disposition": 'attachment; filename="feedback_verified.csv"'}
    return Response(content=buf.getvalue(), media_type="text/csv; charset=utf-8", headers=headers)


@router.patch("/{feedback_id}")
def patch_feedback(feedback_id: int, payload: FeedbackPatch):
    row = feedback_repo.set_decision(feedback_id, payload.decision)
    if row is None:
        raise HTTPException(status_code=404, detail="feedback not found")
    return row
