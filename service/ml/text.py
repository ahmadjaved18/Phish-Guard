"""Email text branch: p_text + real token contributions (coef x tfidf)."""
from functools import lru_cache

import joblib

from .. import config
from .artifacts import get_artifacts
from .features import clean_text

TOP_TOKENS = 6


@lru_cache(maxsize=1)
def _active():
    """(vectorizer, model, vocabulary, coefficients) of the configured text model."""
    if config.TEXT_MODEL == "v1":
        art = get_artifacts()
        return art.vectorizer, art.text_model, art.vocab, art.coef
    d = joblib.load(config.MODELS_DIR / "email_text_v2.joblib")
    return d["vectorizer"], d["model"], d["vectorizer"].get_feature_names_out(), d["model"].coef_.ravel()


def score_text(text: str):
    vectorizer, model, vocab, coef = _active()
    X = vectorizer.transform([clean_text(text)])
    p_text = float(model.predict_proba(X)[0, 1])
    row = X.tocoo()
    scored = [(str(vocab[col]), float(coef[col] * val), float(val)) for col, val in zip(row.col, row.data)]
    positive = sorted((s for s in scored if s[1] > 0), key=lambda s: s[1], reverse=True)[:TOP_TOKENS]
    negative = sorted((s for s in scored if s[1] < 0), key=lambda s: s[1])[:TOP_TOKENS]
    to_obj = lambda s: {"token": s[0], "contribution": round(s[1], 6), "tfidf": round(s[2], 6)}
    signals = {"phishing": [to_obj(s) for s in positive], "legitimate": [to_obj(s) for s in negative]}
    return p_text, signals


def top_words(n: int = 20) -> list[dict]:
    """The strongest words on each side for the active model, in the notebook CSV's column layout."""
    _, _, vocab, coef = _active()
    order = coef.argsort()
    return [{"rank": i + 1, "phishing_word": str(vocab[p]), "phishing_coef": round(float(coef[p]), 4),
             "legit_word": str(vocab[q]), "legit_coef": round(float(coef[q]), 4)}
            for i, (p, q) in enumerate(zip(order[::-1][:n], order[:n]))]
