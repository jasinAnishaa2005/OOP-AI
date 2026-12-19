import logging
from functools import lru_cache
from pathlib import Path

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from alembic.config import Config
from alembic.script import ScriptDirectory
from app.db import get_db

router = APIRouter(tags=["health"])
logger = logging.getLogger(__name__)

_ALEMBIC_DIR = Path(__file__).resolve().parents[3] / "alembic"


@lru_cache
def migration_heads() -> frozenset[str]:
    config = Config()
    config.set_main_option("script_location", str(_ALEMBIC_DIR))
    return frozenset(ScriptDirectory.from_config(config).get_heads())


@router.get("/health")
def health() -> dict:
    """Liveness: the process is up and serving. Deliberately touches nothing else, so a database outage does not
    make the orchestrator restart healthy API processes."""
    return {"status": "ok"}


@router.get("/ready")
def ready(db: Session = Depends(get_db)) -> JSONResponse:
    """Readiness: the database is reachable and its schema is at the migration head this code expects."""
    checks: dict[str, str] = {}
    try:
        db.execute(text("SELECT 1"))
        checks["database"] = "ok"
    except Exception:
        logger.exception("Readiness: database check failed")
        return JSONResponse({"status": "unavailable", "checks": {"database": "error"}}, status_code=503)
    try:
        current = {row[0] for row in db.execute(text("SELECT version_num FROM alembic_version"))}
        checks["migrations"] = "ok" if current == set(migration_heads()) else "outdated"
    except Exception:
        db.rollback()
        checks["migrations"] = "missing"
    healthy = all(value == "ok" for value in checks.values())
    return JSONResponse(
        {"status": "ok" if healthy else "unavailable", "checks": checks}, status_code=200 if healthy else 503
    )
