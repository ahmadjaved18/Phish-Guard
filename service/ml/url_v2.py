"""URL scoring, second generation: model + two plain rules that are always named in the answer.

1. A lookalike of a known brand is phishing, whatever the model says.
2. A very popular site is not flagged on spelling alone. The model reads addresses, it has no idea who Google is.
"""
import json
from functools import lru_cache

import joblib
import numpy as np
import xgboost

from .. import config
from .lookalike import describe, find_lookalike, is_free_hosting, split_host
from .url_features_v2 import FEATURES, canonical, name_text, name_vectorizer, url_features

LOOKALIKE_FLOOR = 0.95
POPULAR_CEILING = 0.10
SHARED_CEILING = 0.40
TOP_FEATURES = 6

# Real, popular services where a stranger can publish a page: trusted owner, untrusted content.
SHARED_HOSTS = ("docs.google.com", "drive.google.com", "sites.google.com", "forms.gle", "forms.office.com", "script.google.com",
                "storage.googleapis.com", "s3.amazonaws.com", "onedrive.live.com", "dropbox.com", "canva.com", "notion.so",
                "bit.ly", "tinyurl.com", "t.co", "t.me", "linktr.ee", "medium.com")


@lru_cache(maxsize=1)
def _artifacts():
    model = joblib.load(config.MODELS_DIR / "url_model_v2.joblib")
    meta = json.loads((config.MODELS_DIR / "url_model_v2.json").read_text(encoding="utf-8"))
    popular = frozenset((config.MODELS_DIR / "popular_sites.txt").read_text(encoding="utf-8").split())
    names = np.load(config.MODELS_DIR / "url_name_model.npz")
    return model, meta["suffix_risk"], popular, names["coef"], float(names["intercept"])


def features(url: str) -> dict[str, float]:
    _, suffix_risk, _, coef, intercept = _artifacts()
    x = name_vectorizer().transform([name_text(url)])
    return url_features(url, suffix_risk, float(coef[x.indices] @ x.data) + intercept)


def site_standing(url: str) -> str | None:
    """'popular', 'shared' (popular, but anyone can publish there) or None."""
    host, _, site, suffix = split_host("http://" + canonical(url))
    if any(host == h or host.endswith("." + h) for h in SHARED_HOSTS):
        return "shared"
    if is_free_hosting(suffix):
        return None
    return "popular" if f"{site}.{suffix}" in _artifacts()[2] else None


def score_url_v2(url: str) -> dict:
    model = _artifacts()[0]
    f = features(url)
    x = np.asarray([[f[k] for k in FEATURES]])
    contribs = model.get_booster().predict(xgboost.DMatrix(x, feature_names=FEATURES), pred_contribs=True)[0]
    p_model = float(model.predict_proba(x)[0, 1])
    items = [{"feature": n, "value": round(float(x[0, i]), 6), "contribution": round(float(contribs[i]), 6)}
             for i, n in enumerate(FEATURES) if abs(contribs[i]) > 1e-6]
    items.sort(key=lambda d: abs(d["contribution"]), reverse=True)

    hit, standing = find_lookalike("http://" + canonical(url)), None
    risk, notes = p_model, []
    if hit:
        risk = max(risk, LOOKALIKE_FLOOR)
        notes.append(describe(hit))
    else:
        standing = site_standing(url)
        if standing == "popular":
            risk = min(risk, POPULAR_CEILING)
            notes.append("Well-known site: its address is genuine")
        elif standing == "shared":
            risk = min(risk, SHARED_CEILING)
            notes.append("Genuine service, but anyone can publish pages on it: check who sent the link")
    return {"p": risk, "p_model": p_model, "explanation": items[:TOP_FEATURES], "notes": notes, "lookalike": hit, "standing": standing}
