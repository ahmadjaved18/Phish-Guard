"""Email text branch: p_text + real token contributions (coef x tfidf)."""
from .artifacts import get_artifacts
from .features import clean_text

TOP_TOKENS = 6


def score_text(text: str):
    art = get_artifacts()
    X = art.vectorizer.transform([clean_text(text)])
    p_text = float(art.text_model.predict_proba(X)[0, 1])
    row = X.tocoo()
    scored = [(str(art.vocab[col]), float(art.coef[col] * val), float(val)) for col, val in zip(row.col, row.data)]
    positive = sorted((s for s in scored if s[1] > 0), key=lambda s: s[1], reverse=True)[:TOP_TOKENS]
    negative = sorted((s for s in scored if s[1] < 0), key=lambda s: s[1])[:TOP_TOKENS]
    to_obj = lambda s: {"token": s[0], "contribution": round(s[1], 6), "tfidf": round(s[2], 6)}
    signals = {"phishing": [to_obj(s) for s in positive], "legitimate": [to_obj(s) for s in negative]}
    return p_text, signals
