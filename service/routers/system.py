"""System info, model report metadata, and read-only figure serving."""
import csv
import json
import re

import fastapi
import pydantic
import starlette
import uvicorn
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from .. import config
from ..ml import artifacts, text
from ..repositories import events as events_repo
from ..repositories import settings as settings_repo

router = APIRouter(prefix="/api", tags=["system"])

_FIGURE_TITLES = {
    "confusion_matrices.png": "Confusion matrices (text, URL, fused)",
    "roc_curves.png": "ROC curves",
    "top_tfidf_words.png": "Top TF-IDF words",
    "url_feature_importance.png": "URL feature importance",
}


def _figure_names() -> list[str]:
    if not config.FIGURES_DIR.exists():
        return []
    return sorted(p.name for p in config.FIGURES_DIR.glob("*.png"))


def _read_csv(name: str) -> list[dict]:
    path = config.OUTPUTS_DIR / name
    if not path.exists():
        return []
    out = []
    with path.open(newline="", encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            obj = {}
            for k, v in row.items():
                if v is None:
                    continue
                if re.fullmatch(r"-?\d+", v.strip()):
                    obj[k] = int(v)
                    continue
                try:
                    obj[k] = float(v)
                except ValueError:
                    obj[k] = v
            out.append(obj)
    return out


@router.get("/system")
def system_info():
    load_error = None
    try:
        art = artifacts.get_artifacts()
        versions = {**art.versions, "fastapi": fastapi.__version__, "uvicorn": uvicorn.__version__,
                    "pydantic": pydantic.__version__, "starlette": starlette.__version__}
    except Exception as exc:  # surfaced in the UI instead of a 500
        load_error = f"{type(exc).__name__}: {exc}"
        versions = {"fastapi": fastapi.__version__, "uvicorn": uvicorn.__version__, "pydantic": pydantic.__version__}
    artifacts_list = []
    if config.MODELS_DIR.exists():
        for p in sorted(config.MODELS_DIR.iterdir()):
            if p.is_file():
                artifacts_list.append({"name": p.name, "bytes": p.stat().st_size})
    st = settings_repo.get_settings()
    db_size = config.DB_PATH.stat().st_size if config.DB_PATH.exists() else 0
    return {
        "models_loaded": load_error is None,
        "load_error": load_error,
        "artifacts": artifacts_list,
        "versions": versions,
        "mode": st["mode"],
        "threshold": st["threshold"],
        "quarantine_threshold": st["quarantine_threshold"],
        "w_text": config.W_TEXT,
        "model_version": config.MODEL_VERSION,
        "db_path": str(config.DB_PATH),
        "db_bytes": db_size,
        "counts": events_repo.table_counts(),
        "figures": [{"name": n, "title": _FIGURE_TITLES.get(n, n), "url": f"/api/model/figures/{n}"} for n in _figure_names()],
    }


@router.get("/model/report")
def model_report():
    metrics_path = config.OUTPUTS_DIR / "metrics.json"
    metrics = {}
    if metrics_path.exists():
        metrics = json.loads(metrics_path.read_text(encoding="utf-8"))
    # Signals of the models in use. The first models' figures come from the notebook's CSV files.
    top_words = _read_csv("top_tfidf_words.csv") if config.TEXT_MODEL == "v1" else text.top_words()
    url_importance = _read_csv("url_feature_importance.csv")
    v2_path = config.OUTPUTS_DIR / "url_v2_metrics.json"
    if config.URL_MODEL != "v1" and v2_path.exists():
        url_importance = json.loads(v2_path.read_text(encoding="utf-8"))["importance"]
    results = _read_csv("results_table.csv")
    figures = [{"name": n, "title": _FIGURE_TITLES.get(n, n), "url": f"/api/model/figures/{n}"} for n in _figure_names()]
    return {
        "metrics": metrics,
        "results_table": results,
        "top_tfidf_words": top_words,
        "url_feature_importance": url_importance,
        "active": {"url": config.URL_MODEL, "text": config.TEXT_MODEL},
        "figures": figures,
        "w_text": config.W_TEXT,
        "preset_threshold": config.PRESET_THRESHOLD_LOW_FPR,
    }


@router.get("/model/figures/{name}")
def model_figure(name: str):
    if name not in _figure_names():
        raise HTTPException(status_code=404, detail="figure not found")
    return FileResponse(config.FIGURES_DIR / name)
