"""GET /api/settings, PUT /api/settings, POST /api/admin/purge."""
from fastapi import APIRouter, HTTPException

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
    return {"scope": payload.scope, "deleted": deleted}
