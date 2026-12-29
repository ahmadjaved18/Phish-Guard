"""Events API: list/filter, detail, admin review of quarantined items."""
import re
from typing import Literal

from fastapi import APIRouter, HTTPException, Query

from ..repositories import events as events_repo
from ..repositories import feedback as feedback_repo
from ..schemas import ReviewRequest

router = APIRouter(prefix="/api/events", tags=["events"])

_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_REVIEW_STATUS = {"confirm_phishing": "confirmed_phishing", "release_safe": "released_safe"}


def _date_or_422(name: str, value: str | None) -> str | None:
    if value is None or value == "":
        return None
    if not _DATE.match(value):
        raise HTTPException(status_code=422, detail=f"{name} must be YYYY-MM-DD")
    return value


@router.get("")
def list_events(
    action: str | None = None,
    status: str | None = None,
    source: str | None = None,
    kind: str | None = None,
    q: str | None = Query(default=None, max_length=200),
    date_from: str | None = Query(default=None, alias="from"),
    date_to: str | None = Query(default=None, alias="to"),
    min_risk: float | None = Query(default=None, ge=0.0, le=1.0),
    max_risk: float | None = Query(default=None, ge=0.0, le=1.0),
    sort: Literal["ts_desc", "ts_asc", "risk_desc", "risk_asc"] = "ts_desc",
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
):
    total, items = events_repo.list_events(
        action=action or None, status=status or None, source=source or None, kind=kind or None,
        q=(q or "").strip() or None, date_from=_date_or_422("from", date_from),
        date_to=_date_or_422("to", date_to), min_risk=min_risk, max_risk=max_risk,
        sort=sort, limit=limit, offset=offset,
    )
    return {"total": total, "items": items, "limit": limit, "offset": offset}


@router.get("/{event_id}")
def get_event(event_id: int):
    event = events_repo.get_event(event_id)
    if event is None:
        raise HTTPException(status_code=404, detail="event not found")
    return event


@router.post("/{event_id}/review")
def review_event(event_id: int, payload: ReviewRequest):
    event = events_repo.get_event(event_id)
    if event is None:
        raise HTTPException(status_code=404, detail="event not found")
    if event["kind"] != "email":
        raise HTTPException(status_code=422, detail="only email events can be reviewed")
    events_repo.set_status(event_id, _REVIEW_STATUS[payload.decision])
    feedback = feedback_repo.upsert_admin_verified(event, payload.decision, payload.note)
    return {"event": events_repo.get_event(event_id), "feedback": feedback}
