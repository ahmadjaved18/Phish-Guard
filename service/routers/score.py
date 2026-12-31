"""POST /api/score/url and /api/score/email. Every score is logged as an event."""
import json

from fastapi import APIRouter

from .. import config
from ..ml import fusion
from ..repositories import events as events_repo
from ..repositories import settings as settings_repo
from ..schemas import EmailScoreRequest, UrlScoreRequest

router = APIRouter(prefix="/api/score", tags=["score"])


def score_url_record(url: str, source: str = "api") -> tuple[dict, list[str]]:
    st = settings_repo.get_settings()
    a = fusion.analyze_url(url)
    sug, action = fusion.decide(a["risk"], st)
    reasons = fusion.build_reasons(a["risk"], st["threshold"], explanation=a["explanation"], notes=a["notes"])
    event = events_repo.insert_event({
        "source": source, "kind": "url", "subject": None, "sender": None, "department": None,
        "snippet": url[:200], "body": None, "url": url, "links_json": None,
        "p_text": None, "p_url": a["p_url"], "risk": a["risk"], "action": action,
        "suggested_action": sug, "status": "new", "mode": st["mode"],
        "threshold": st["threshold"], "threshold_q": st["quarantine_threshold"],
        "reasons_json": json.dumps({"reasons": reasons, "explanation": a["explanation"]}),
        "demo": 0, "meta_json": None,
    })
    return event, reasons


def score_email_record(
    text: str, *, subject=None, sender=None, source="api", ts=None, department=None,
    demo=0, meta=None, settings=None, mode=None,
) -> tuple[dict, dict, list[str]]:
    """Score + persist. Optional overrides are used by the demo seeder only."""
    st = settings or settings_repo.get_settings()
    mode_used = mode or st["mode"]
    # Demo subjects are cut from the body by the seeder, so scoring them would count those words twice.
    a = fusion.analyze_email(text if demo else fusion.with_subject(subject, text))
    sug, action = fusion.decide(a["risk"], {**st, "mode": mode_used})
    reasons = fusion.build_reasons(a["risk"], st["threshold"], text_signals=a["text_signals"], links=a["links"], not_scored=a["links_not_scored"], notes=a["notes"])
    event = events_repo.insert_event({
        "ts": ts, "source": source, "kind": "email", "subject": subject, "sender": sender,
        "department": department, "snippet": text[:200],
        # Minimum-data rule: full body is kept only when the email is actually quarantined.
        "body": text if action == "quarantine" else None, "url": None,
        "links_json": json.dumps(a["links"]), "p_text": a["p_text"], "p_url": a["p_url"],
        "risk": a["risk"], "action": action, "suggested_action": sug,
        "status": "quarantined" if action == "quarantine" else "new", "mode": mode_used,
        "threshold": st["threshold"], "threshold_q": st["quarantine_threshold"],
        "reasons_json": json.dumps({"reasons": reasons, "text_signals": a["text_signals"]}),
        "demo": demo, "meta_json": json.dumps(meta) if meta else None,
    })
    return event, a, reasons


@router.post("/url")
def score_url(payload: UrlScoreRequest):
    event, reasons = score_url_record(payload.url, payload.source)
    risk = event["risk"]
    return {
        "event_id": event["id"],
        "risk": risk,
        "score_pct": event["score_pct"],
        "verdict": fusion.verdict_for(risk, event["threshold"]),
        "action": event["action"],
        "suggested_action": event["suggested_action"],
        "p_url": event["p_url"],
        "explanation": event["reasons"].get("explanation", []),
        "reasons": reasons,
        "mode": event["mode"],
        "threshold": event["threshold"],
        "quarantine_threshold": event["threshold_q"],
        "model_version": config.MODEL_VERSION,
    }


@router.post("/email")
def score_email(payload: EmailScoreRequest):
    event, a, reasons = score_email_record(
        payload.text, subject=payload.subject, sender=payload.sender, source=payload.source
    )
    return {
        "event_id": event["id"],
        "risk": a["risk"],
        "score_pct": event["score_pct"],
        "verdict": fusion.verdict_for(a["risk"], event["threshold"]),
        "action": event["action"],
        "suggested_action": event["suggested_action"],
        "w": a["w"],
        "p_text": a["p_text"],
        "p_url": a["p_url"],
        "has_link": a["has_link"],
        "links": a["links"],
        "text_signals": a["text_signals"],
        "reasons": reasons,
        "mode": event["mode"],
        "threshold": event["threshold"],
        "quarantine_threshold": event["threshold_q"],
        "model_version": config.MODEL_VERSION,
    }
