"""URL features for the v2 model.

The first model learned "has www." and "has https" instead of phishing, because its training set collected the two
classes differently. Here the scheme, "www.", trailing slash and #fragment are removed before anything is measured, so
none of them can change a score.
"""
import math
import re
from collections import Counter
from urllib.parse import urlsplit

from sklearn.feature_extraction.text import HashingVectorizer

from .lookalike import ACCOUNT_WORDS, find_lookalike, is_free_hosting, split_host

_IPV4 = re.compile(r"(?:\d{1,3}\.){3}\d{1,3}")
_CONSONANTS = re.compile(r"[bcdfghjklmnpqrstvwxz]+")

FEATURES = [
    "host_len", "site_len", "site_digits", "site_hyphens", "site_entropy", "site_vowel_ratio", "site_consonant_run",
    "sub_count", "sub_len", "sub_digits", "sub_hyphens", "sub_entropy", "suffix_len", "suffix_risk", "free_hosting",
    "ip_host", "has_port", "has_at", "punycode", "lookalike", "account_words_host", "account_words_path",
    "path_len", "path_depth", "path_digits", "path_hyphens", "path_entropy", "path_mixed_case", "script_page",
    "query_len", "query_params", "percent_codes", "name_score",
]


def canonical(url: str) -> str:
    """Drop everything that says nothing about who owns the link."""
    u = re.sub(r"^[a-z][a-z0-9+.-]*://", "", str(url).strip(), flags=re.I)
    u = re.sub(r"^www\.", "", u, flags=re.I).split("#", 1)[0]
    return u.rstrip("/")


def name_text(url: str) -> str:
    """The site's name as text, for the character model behind name_score."""
    _, sub, site, suffix = split_host("http://" + canonical(url))
    return f"^{sub}.{site}$ {suffix}"


def name_vectorizer() -> HashingVectorizer:
    return HashingVectorizer(analyzer="char", ngram_range=(2, 4), n_features=2**18, lowercase=False)


def _entropy(s: str) -> float:
    n = len(s)
    return -sum(c / n * math.log2(c / n) for c in Counter(s).values()) if n else 0.0


def _digits(s: str) -> int:
    return sum(c.isdigit() for c in s)


def url_features(url: str, suffix_risk: dict[str, float], name_score: float = 0.0) -> dict[str, float]:
    full = "http://" + canonical(url)
    host, sub, site, suffix = split_host(full)
    try:
        parts = urlsplit(full)
        path, query, netloc = parts.path, parts.query, parts.netloc
    except ValueError:
        path, query, netloc = "", "", ""
    low_path = f"{path}?{query}".lower()
    letters = sum(c.isalpha() for c in site)
    runs = _CONSONANTS.findall(site)
    ip = bool(_IPV4.fullmatch(host))
    f = {
        "host_len": len(host), "site_len": len(site), "site_digits": _digits(site), "site_hyphens": site.count("-"),
        "site_entropy": _entropy(site), "site_vowel_ratio": sum(c in "aeiouy" for c in site) / letters if letters else 0.0,
        "site_consonant_run": max(map(len, runs), default=0),
        "sub_count": len(sub.split(".")) if sub else 0, "sub_len": len(sub), "sub_digits": _digits(sub),
        "sub_hyphens": sub.count("-"), "sub_entropy": _entropy(sub),
        "suffix_len": len(suffix), "suffix_risk": 0.0 if ip else suffix_risk.get(suffix, suffix_risk.get("*", 0.0)),
        "free_hosting": is_free_hosting(suffix), "ip_host": ip, "has_port": bool(re.search(r":\d+$", netloc)),
        "has_at": "@" in netloc, "punycode": "xn--" in host, "lookalike": find_lookalike(full) is not None,
        "account_words_host": sum(w in host for w in ACCOUNT_WORDS),
        "account_words_path": sum(w in low_path for w in ACCOUNT_WORDS),
        "path_len": len(path), "path_depth": sum(1 for s in path.split("/") if s), "path_digits": _digits(path),
        "path_hyphens": path.count("-"), "path_entropy": _entropy(path),
        "path_mixed_case": sum(bool(re.search(r"[a-z][A-Z]|[A-Z][a-z]+[A-Z]", s)) for s in path.split("/")),
        "script_page": bool(re.search(r"\.(php|asp|aspx|jsp|cgi)$", path, re.I)),
        "query_len": len(query), "query_params": query.count("=") if query else 0,
        "percent_codes": len(re.findall(r"%[0-9a-fA-F]{2}", full)), "name_score": name_score,
    }
    return {k: float(f[k]) for k in FEATURES}

