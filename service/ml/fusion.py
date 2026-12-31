"""Fusion + decision logic + human-readable reasons. Single source of truth for actions."""
from .. import config
from .features import extract_urls
from .links import score_link
from .lookalike import describe, find_lookalike
from .text import score_text
from .url_v2 import score_url_v2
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


def analyze_url(url: str, model: str = config.URL_MODEL) -> dict:
    if model == "v1":
        p, explanation = score_url(url)
        return {"p_url": p, "risk": p, "explanation": explanation, "notes": [], "lookalike": None, "standing": None}
    r = score_url_v2(url)
    return {"p_url": r["p_model"], "risk": r["p"], **{k: r[k] for k in ("explanation", "notes", "lookalike", "standing")}}


def with_subject(subject: str | None, text: str) -> str:
    """Subject line first, then body: the layout of the training emails."""
    subject = (subject or "").strip()
    return f"{subject}\n{text}" if subject else text


def _worst_text(versions: list[str], parts: list[str]) -> tuple[float, dict]:
    """Highest text score. Short parts, such as a footer, score unreliably on their own and count only when the model is sure."""
    best = max((score_text(t) for t in versions), key=lambda x: x[0])
    for t in parts:
        words = len(t.split())
        if words < 8:
            continue
        found = score_text(t)
        if found[0] > best[0] and (words >= 40 or found[0] >= 0.95):
            best = found
    return best


def analyze_email(text: str, extra_links: list[str] = (), versions: list[str] = (), parts: list[str] = ()) -> dict:
    """Text score + links scored by the fusion link model (p_url = max).

    The model scores at most MAX_LINKS_PER_EMAIL links, brand imitations first. The lookalike rule checks every link.
    `versions` are other readings of the whole email and `parts` are pieces of it. Added harmless text can lower the score of
    the whole, so the highest text score counts.
    """
    p_text, signals = _worst_text([text, *versions], parts)
    found = [(u, find_lookalike(u)) for u in dict.fromkeys([*extract_urls(text), *extra_links])]
    found.sort(key=lambda x: x[1] is None)
    links = []
    for u, fake in found[: config.MAX_LINKS_PER_EMAIL]:
        p, explanation = score_link(u)
        links.append({"url": u, "p": p, "explanation": explanation, "lookalike": fake})
    p_url = max((l["p"] for l in links), default=None)
    risk = fuse(p_text, p_url)
    fakes = [l["lookalike"] for l in links if l["lookalike"]]
    if fakes:
        risk = max(risk, config.LOOKALIKE_EMAIL_FLOOR)
    return {
        "w": config.W_TEXT,
        "p_text": p_text,
        "p_url": p_url,
        "has_link": bool(links),
        "links": links,
        "links_not_scored": len(found) - len(links),
        "text_signals": signals,
        "risk": risk,
        "notes": list(dict.fromkeys(describe(f) for f in fakes))[:2],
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
    # v2 model
    "name_score": lambda v: "site name spelled like known phishing sites" if v > 0 else "site name reads like an ordinary site",
    "suffix_risk": lambda v: "domain ending common in phishing" if v > 0 else "domain ending common on ordinary sites",
    "lookalike": lambda v: "imitates a known brand" if v else "no brand imitation found",
    "free_hosting": lambda v: "on free hosting anyone can use" if v else "on its own domain",
    "ip_host": lambda v: "raw IP address used as host" if v else "host is a named domain",
    "account_words_host": lambda v: f"{int(v)} account word(s) such as 'login' in the site name",
    "account_words_path": lambda v: f"{int(v)} account word(s) such as 'login' after the site name",
    "script_page": lambda v: "opens a script page (.php or similar)" if v else "not a script page",
    "host_len": lambda v: f"address is {int(v)} characters long",
    "site_len": lambda v: f"site name is {int(v)} characters long",
    "site_digits": lambda v: f"{int(v)} digit(s) in the site name",
    "site_hyphens": lambda v: f"{int(v)} hyphen(s) in the site name",
    "site_entropy": lambda v: f"site name randomness {v:.2f}",
    "site_vowel_ratio": lambda v: f"{v:.0%} vowels in the site name",
    "site_consonant_run": lambda v: f"{int(v)} consonants in a row in the site name",
    "sub_count": lambda v: f"{int(v)} subdomain level(s)",
    "sub_len": lambda v: f"subdomain is {int(v)} characters long",
    "sub_digits": lambda v: f"{int(v)} digit(s) in the subdomain",
    "sub_hyphens": lambda v: f"{int(v)} hyphen(s) in the subdomain",
    "sub_entropy": lambda v: f"subdomain randomness {v:.2f}",
    "path_depth": lambda v: f"path is {int(v)} level(s) deep",
    "path_digits": lambda v: f"{int(v)} digit(s) in the path",
    "path_hyphens": lambda v: f"{int(v)} hyphen(s) in the path",
    "path_mixed_case": lambda v: f"{int(v)} random-looking path part(s)" if v else "no random-looking path parts",
    "query_params": lambda v: f"{int(v)} query value(s)",
    "percent_codes": lambda v: f"{int(v)} percent-encoded character(s)",
}


def feature_phrase(feature: str, value: float) -> str:
    fn = _PHRASES.get(feature)
    return fn(value) if fn else f"{feature.replace('_', ' ')} = {value:g}"


def _url_reasons(explanation, positive: bool, limit: int = 3) -> list[str]:
    picks = [e for e in explanation if (e["contribution"] > 0) == positive and abs(e["contribution"]) > 1e-9][:limit]
    return [f"{feature_phrase(e['feature'], e['value'])} ({e['feature']} = {e['value']:g}, {e['contribution']:+.2f})" for e in picks]


def build_reasons(risk: float, threshold: float, *, explanation=None, text_signals=None, links=None, not_scored=0, notes=()) -> list[str]:
    flagged = risk >= threshold
    reasons: list[str] = list(notes)  # rules come first: they name the brand or the site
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
            count = f"{len(links)} of {len(links) + not_scored} links" if not_scored else f"All {len(links)} link(s)"
            tail = ". The rest were only checked for brand imitations" if not_scored else ""
            reasons.append(f"{count} scored below {threshold:.2f} (max {worst['p']:.2f}){tail}")
    if not reasons:
        side = "above" if flagged else "below"
        reasons.append(f"Model risk {risk:.2f} is {side} the threshold {threshold:.2f}")
    return reasons[:5]
