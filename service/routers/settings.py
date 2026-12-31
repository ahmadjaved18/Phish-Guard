"""GET /api/settings, PUT /api/settings, POST /api/admin/purge."""
import logging
import sqlite3
from contextlib import closing

from fastapi import APIRouter, HTTPException

from .. import db
from ..repositories import events as events_repo
from ..repositories import feedback as feedback_repo
from ..repositories import settings as settings_repo
from ..schemas import PurgeRequest, SettingsUpdate

router = APIRouter(prefix="/api", tags=["settings"])


@router.get("/settings")
def get_settings():
    return settings_repo.get_settings()


@router.put("/settings")
def put_settings(payload: SettingsUpdate):
    try:
        return settings_repo.update_settings(payload.model_dump(exclude_unset=True))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/admin/purge")
def purge(payload: PurgeRequest):
    deleted = {"events": 0, "feedback": 0}
    if payload.scope in ("events", "all"):
        deleted["events"] = events_repo.purge_events()
    if payload.scope in ("feedback", "all"):
        deleted["feedback"] = feedback_repo.purge_feedback()
    try:
        with closing(db.connect()) as conn:
            db.erase_deleted(conn)
    except sqlite3.OperationalError:  # busy: the rows are deleted, and their space is reused later
        logging.getLogger("uvicorn.error").warning("Purged rows could not be erased from the file yet")
    return {"scope": payload.scope, "deleted": deleted}
