"""/api/lab/*: score without storing anything. Used by Fool the AI, email files, the game and the extension's page check."""
import json
import random
from functools import lru_cache

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field, field_validator

from .. import config
from ..ml import fusion
from ..ml.email_file import NotAnEmail, read_email_file
from ..repositories import settings as settings_repo
from ..schemas import _check_http_url

router = APIRouter(prefix="/api/lab", tags=["lab"])

MAX_EMAIL_FILE = 10 * 1024 * 1024
MAX_PAGE_LINKS = 60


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


class LabUrls(BaseModel):
    urls: list[str] = Field(max_length=MAX_PAGE_LINKS)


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


@router.post("/urls")
def lab_urls(payload: LabUrls):
    """All links of one web page, current model only. Links that are not valid web addresses are left out."""
    st = settings_repo.get_settings()
    items = []
    for raw in dict.fromkeys(payload.urls):
        try:
            url = _check_http_url(raw)
        except ValueError:
            continue
        a = fusion.analyze_url(url)
        reasons = fusion.build_reasons(a["risk"], st["threshold"], explanation=a["explanation"], notes=a["notes"])
        items.append({"url": raw, "risk": a["risk"], "flagged": a["risk"] >= st["threshold"], "reason": reasons[0]})
    return {"threshold": st["threshold"], "quarantine_threshold": st["quarantine_threshold"], "items": items}


def _score_email_file(raw: bytes) -> dict:
    st = settings_repo.get_settings()
    mail = read_email_file(raw)
    text = mail.pop("text")[:200_000]
    hrefs = mail.pop("links")
    a = fusion.analyze_email(fusion.with_subject(mail["subject"], text), hrefs)
    model_flagged = a["risk"] >= st["threshold"]
    return {**mail, "threshold": st["threshold"], "quarantine_threshold": st["quarantine_threshold"], "risk": a["risk"],
            "model_flagged": model_flagged, "flagged": model_flagged or any(f["level"] == "danger" for f in mail["findings"]),
            "p_text": a["p_text"], "p_url": a["p_url"], "w": a["w"], "has_link": a["has_link"], "notes": a["notes"],
            "text_signals": a["text_signals"], "links": a["links"],
            "reasons": fusion.build_reasons(a["risk"], st["threshold"], text_signals=a["text_signals"], links=a["links"], notes=a["notes"])}


@router.post("/email-file")
async def lab_email_file(request: Request):
    """Body: the raw .eml file. The content type is required, so another website cannot send a file here."""
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "message/rfc822":
        raise HTTPException(status_code=415, detail="send the file with content type message/rfc822")
    raw = bytearray()
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > MAX_EMAIL_FILE:
            raise HTTPException(status_code=413, detail="The file is larger than 10 MB.")
    try:
        return await run_in_threadpool(_score_email_file, bytes(raw))
    except NotAnEmail as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@lru_cache(maxsize=1)
def _quiz_links() -> list[dict]:
    return json.loads((config.DATA_DIR / "quiz_links.json").read_text(encoding="utf-8"))


@router.get("/quiz")
def quiz(n: int = Query(default=10, ge=2, le=30)):
    """Real links with known answers and the current model's verdict, from websites the model never trained on."""
    st = settings_repo.get_settings()
    out = []
    for item in random.sample(_quiz_links(), n):
        a = fusion.analyze_url(item["url"])
        out.append({**item, "risk": a["risk"], "ai_says_phishing": a["risk"] >= st["threshold"],
                    "reasons": fusion.build_reasons(a["risk"], st["threshold"], explanation=a["explanation"], notes=a["notes"])[:2]})
    return {"items": out}


@router.get("/evidence")
def evidence():
    """Measured results shown on the page. Missing files simply leave their section out."""
    out = {}
    for key, name in (("url", "url_v2_metrics.json"), ("email", "email_generalisation.json")):
        path = config.OUTPUTS_DIR / name
        out[key] = json.loads(path.read_text(encoding="utf-8")) if path.exists() else None
    return out
