"""FastAPI app factory: host check, routers, dashboard static mount, startup DB init + model warm-up."""
import logging
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import config, db
from .ml import fusion
from .routers import events, feedback, lab, score, settings, stats, system

log = logging.getLogger("uvicorn.error")


def _warm_up() -> None:
    """Load the models and run each scoring path once, so the first real scan beats the extension's 1.5 s timeout."""
    try:
        fusion.analyze_url("https://www.example.com/")
        fusion.analyze_email("warm up https://www.example.com/")
    except Exception:  # keep serving: /api/system reports the load error to the dashboard
        log.exception("Model warm-up failed")


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_db()
    # Background thread: the port opens immediately, and early scans wait on the model lock.
    threading.Thread(target=_warm_up, name="model-warm-up", daemon=True).start()
    yield


def create_app() -> FastAPI:
    app = FastAPI(title="PhishGuard", version="2.0.0", lifespan=lifespan)
    # No CORS headers on purpose: there is no login, so other websites must not be able to read this API.
    # The dashboard is same-origin and the extension has host_permissions, so neither needs them.
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=config.ALLOWED_HOSTS)
    for router in (score.router, events.router, feedback.router, stats.router, settings.router, system.router, lab.router):
        app.include_router(router)
    if config.DASHBOARD_DIR.exists():
        app.mount("/", StaticFiles(directory=str(config.DASHBOARD_DIR), html=True), name="dashboard")
    return app


app = create_app()
