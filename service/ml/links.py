"""Link model used inside email fusion (link_model_for_fusion.joblib, same 27 features)."""
from .artifacts import get_artifacts
from .urls import score_xgb


def score_link(url: str):
    return score_xgb(get_artifacts().link_model, url)
