"""Lazy-load saved joblib models + feature order exactly once per process."""
import json
import threading

import joblib
import numpy as np
import pandas as pd
import sklearn
import xgboost

from .. import config

_lock = threading.Lock()
_cache = None


class Artifacts:
    def __init__(self) -> None:
        self.vectorizer = joblib.load(config.MODELS_DIR / "email_tfidf_vectorizer.joblib")
        self.text_model = joblib.load(config.MODELS_DIR / "email_text_model.joblib")
        self.link_model = joblib.load(config.MODELS_DIR / "link_model_for_fusion.joblib")
        self.url_model = joblib.load(config.MODELS_DIR / "url_model.joblib")
        self.feature_order = json.loads((config.MODELS_DIR / "url_features.json").read_text(encoding="utf-8"))
        self.vocab = self.vectorizer.get_feature_names_out()
        self.coef = np.asarray(self.text_model.coef_).ravel()
        self.versions = {
            "python": ".".join(map(str, __import__("sys").version_info[:3])),
            "scikit-learn": sklearn.__version__,
            "xgboost": xgboost.__version__,
            "pandas": pd.__version__,
            "numpy": np.__version__,
            "joblib": joblib.__version__,
        }


def get_artifacts() -> Artifacts:
    global _cache
    if _cache is None:
        with _lock:
            if _cache is None:
                _cache = Artifacts()
    return _cache


def models_loaded() -> bool:
    return _cache is not None
