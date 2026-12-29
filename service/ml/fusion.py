"""Fusion + decision logic + human-readable reasons. Single source of truth for actions."""
from .. import config
from .features import extract_urls
from .links import score_link
from .text import score_text
from .urls import score_url


def fuse(p_text: float, p_url: float | None, w: float = config.W_TEXT) -> float:
    """No link -> text probability only; with link -> w * p_text + (1 - w) * p_url."""
    if p_url is None:
        return float(p_text)
    return float(w * p_text + (1.0 - w) * p_url)


def suggested_action(risk: float, threshold: float, quarantine_threshold: float) -> str:
    if risk < threshold:
        return "deliver"
    if risk < quarantine_threshold:
        return "warn"
    return "quarantine"


def decide(risk: float, settings: dict) -> tuple[str, str]:
    """Return (suggested_action, action) for the active phase/mode."""
    sug = suggested_action(risk, float(settings["threshold"]), float(settings["quarantine_threshold"]))
    mode = settings["mode"]
    if mode == "monitor":
        action = "logged"
    elif mode == "warn":
        action = "warn" if sug in ("warn", "quarantine") else "deliver"
    else:  # quarantine
        action = sug
    return sug, action


def verdict_for(risk: float, threshold: float) -> str:
    return "phishing" if risk >= threshold else "legitimate"


def analyze_url(url: str) -> dict:
    p, explanation = score_url(url)
    return {"p_url": p, "risk": p, "explanation": explanation}


def with_subject(subject: str | None, text: str) -> str:
    """Subject line first, then body: the layout of the training emails."""
    subject = (subject or "").strip()
    return f"{subject}\n{text}" if subject else text


def analyze_email(text: str) -> dict:
    """Text score + every extracted link scored by the fusion link model (p_url = max)."""
    p_text, signals = score_text(text)
    links = []
    for u in extract_urls(text)[: config.MAX_LINKS_PER_EMAIL]:  # shortcut: cap 25 links/email, upgrade if bulk scanning
        p, explanation = score_link(u)
        links.append({"url": u, "p": p, "explanation": explanation})
    p_url = max((l["p"] for l in links), default=None)
    return {
        "w": config.W_TEXT,
        "p_text": p_text,
        "p_url": p_url,
        "has_link": bool(links),
        "links": links,
        "text_signals": signals,
        "risk": fuse(p_text, p_url),
    }


# --- reasons: built strictly from model numbers, never invented ---

_PHRASES = {
    "has_https": lambda v: "no HTTPS" if v == 0 else "uses HTTPS",
    "subdomain_count": lambda v: f"{int(v)} subdomain(s) in host",
    "at_symbol_count": lambda v: f"'@' appears {int(v)}x in the URL",
    "url_has_ipv4": lambda v: "raw IP address used as host" if v else "host is a named domain",
    "sld_has_hyphen": lambda v: "hyphen in domain name" if v else "no hyphen in domain name",
    "sld_has_digit": lambda v: "digit in domain name" if v else "no digit in domain name",
    "sld_len": lambda v: f"domain label length {int(v)}",
    "domain_len": lambda v: f"host length {int(v)}",
    "url_len": lambda v: f"URL length {int(v)}",
    "tld_len": lambda v: f"TLD length {int(v)}",
    "path_len": lambda v: f"path length {int(v)}",
    "path_token_count": lambda v: f"{int(v)} path token(s)",
    "domain_token_count": lambda v: f"{int(v)} host token(s)",
    "query_len": lambda v: f"query length {int(v)}",
    "url_depth": lambda v: f"URL depth {int(v)}",
    "hyphen_count_domain_path": lambda v: f"{int(v)} hyphen(s) in host/path",
    "underscore_count_path_query": lambda v: f"{int(v)} underscore(s) in path/query",
    "digit_count": lambda v: f"{int(v)} digit(s) in URL",
    "dot_count_domain": lambda v: f"{int(v)} dot(s) in host",
    "slash_count": lambda v: f"{int(v)} slash(es)",
    "spl_char_count": lambda v: f"{int(v)} special character(s)",
    "alphabet_count": lambda v: f"{int(v)} letter(s)",
    "url_entropy": lambda v: f"URL entropy {v:.2f}",
    "domain_entropy": lambda v: f"host entropy {v:.2f}",
    "sld_entropy": lambda v: f"domain entropy {v:.2f}",
    "path_entropy": lambda v: f"path entropy {v:.2f}",
    "avg_token_length": lambda v: f"average token length {v:.1f}",
}


def feature_phrase(feature: str, value: float) -> str:
    fn = _PHRASES.get(feature)
    return fn(value) if fn else f"{feature.replace('_', ' ')} = {value:g}"


def _url_reasons(explanation, positive: bool, limit: int = 3) -> list[str]:
    picks = [e for e in explanation if (e["contribution"] > 0) == positive and abs(e["contribution"]) > 1e-9][:limit]
    return [f"{feature_phrase(e['feature'], e['value'])} ({e['feature']} = {e['value']:g}, {e['contribution']:+.2f})" for e in picks]


def build_reasons(risk: float, threshold: float, *, explanation=None, text_signals=None, links=None) -> list[str]:
    flagged = risk >= threshold
    reasons: list[str] = []
    if text_signals is not None:
        tokens = text_signals["phishing"] if flagged else text_signals["legitimate"]
        names = [t["token"] for t in tokens[:4]]
        if names:
            label = "Phishing-associated words" if flagged else "Legitimate-associated words"
            reasons.append(f"{label}: {', '.join(names)}")
    if explanation is not None:
        reasons += _url_reasons(explanation, positive=flagged)
    if links:
        worst = max(links, key=lambda l: l["p"])
        short = worst["url"] if len(worst["url"]) <= 70 else worst["url"][:67] + "..."
        if flagged or worst["p"] >= threshold:
            phrases = [feature_phrase(e["feature"], e["value"]) for e in worst["explanation"] if e["contribution"] > 0][:2]
            tail = f": {'; '.join(phrases)}" if phrases else ""
            reasons.append(f"Worst link scored {worst['p']:.2f} ({short}){tail}")
        else:
            reasons.append(f"All {len(links)} link(s) scored below {threshold:.2f} (max {worst['p']:.2f})")
    if not reasons:
        side = "above" if flagged else "below"
        reasons.append(f"Model risk {risk:.2f} is {side} the threshold {threshold:.2f}")
    return reasons[:5]
