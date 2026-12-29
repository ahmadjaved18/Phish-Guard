"""POST /api/lab/*: score without logging, for the Fool the AI page. Links are scored by both URL models."""
import json

from fastapi import APIRouter
from pydantic import BaseModel, Field, field_validator

from .. import config
from ..ml import fusion
from ..repositories import settings as settings_repo
from ..schemas import _check_http_url

router = APIRouter(prefix="/api/lab", tags=["lab"])


class LabUrl(BaseModel):
    url: str

    @field_validator("url")
    @classmethod
    def _url(cls, v: str) -> str:
        return _check_http_url(v)


class LabEmail(BaseModel):
    subject: str | None = Field(default=None, max_length=1_000)
    text: str = Field(min_length=1, max_length=20_000)
    links: list[str] = Field(default=[], max_length=50)  # link targets that are not visible in the text

    @field_validator("links")
    @classmethod
    def _links(cls, v: list[str]) -> list[str]:
        return [u for u in v if u.lower().startswith(("http://", "https://")) and len(u) <= 4096]


def _url_answer(url: str, model: str, threshold: float) -> dict:
    a = fusion.analyze_url(url, model)
    return {"risk": a["risk"], "flagged": a["risk"] >= threshold, "explanation": a["explanation"], "lookalike": a["lookalike"],
            "standing": a["standing"],
            "reasons": fusion.build_reasons(a["risk"], threshold, explanation=a["explanation"], notes=a["notes"])}


@router.post("/url")
def lab_url(payload: LabUrl):
    st = settings_repo.get_settings()
    return {"threshold": st["threshold"], "quarantine_threshold": st["quarantine_threshold"],
            "v1": _url_answer(payload.url, "v1", st["threshold"]), "v2": _url_answer(payload.url, "v2", st["threshold"])}


@router.post("/email")
def lab_email(payload: LabEmail):
    st = settings_repo.get_settings()
    a = fusion.analyze_email(fusion.with_subject(payload.subject, payload.text), payload.links)
    return {"threshold": st["threshold"], "quarantine_threshold": st["quarantine_threshold"], "risk": a["risk"],
            "flagged": a["risk"] >= st["threshold"], "text_signals": a["text_signals"], "links": a["links"],
            "reasons": fusion.build_reasons(a["risk"], st["threshold"], text_signals=a["text_signals"], links=a["links"], notes=a["notes"])}


@router.get("/evidence")
def evidence():
    """Measured results shown on the page. Missing files simply leave their section out."""
    out = {}
    for key, name in (("url", "url_v2_metrics.json"), ("email", "email_generalisation.json")):
        path = config.OUTPUTS_DIR / name
        out[key] = json.loads(path.read_text(encoding="utf-8")) if path.exists() else None
    return out
