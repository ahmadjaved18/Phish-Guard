"""Standalone URL model (url_model.joblib): probability + XGBoost pred_contribs."""
import numpy as np
import xgboost

from .artifacts import get_artifacts
from .features import feature_vector

TOP_FEATURES = 6


def score_xgb(model, url: str):
    """Return (p_phishing, explanation) for any XGBoost URL model using the 27-feature order."""
    art = get_artifacts()
    order = art.feature_order
    x = feature_vector(url, order)
    X = np.asarray([x], dtype=float)
    p = float(model.predict_proba(X)[0, 1])
    # pred_contribs is in log-odds space; last column is the bias term.
    contribs = model.get_booster().predict(xgboost.DMatrix(X, feature_names=list(order)), pred_contribs=True)[0]
    items = []
    for i, name in enumerate(order):
        c = float(contribs[i])
        if abs(c) > 1e-9:
            items.append({"feature": name, "value": round(float(x[i]), 6), "contribution": c})
    items.sort(key=lambda d: abs(d["contribution"]), reverse=True)
    explanation = [{**d, "contribution": round(d["contribution"], 6)} for d in items[:TOP_FEATURES]]
    return p, explanation


def score_url(url: str):
    return score_xgb(get_artifacts().url_model, url)
