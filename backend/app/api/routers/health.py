"""/health/live и /health/ready (архитектура 14.3). Без префикса /v1."""
from __future__ import annotations

from pathlib import Path

from alembic.config import Config
from alembic.script import ScriptDirectory
from fastapi import APIRouter, Depends, Response
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.deps import get_db

MIGRATIONS = Path(__file__).resolve().parents[3] / "migrations"
config = Config()
config.set_main_option("script_location", str(MIGRATIONS))
EXPECTED = set(ScriptDirectory.from_config(config).get_heads())

router = APIRouter(prefix="/health", tags=["health"])


@router.get("/live", operation_id="health_live")
def live():
    return {"status": "ok"}


@router.get("/ready", operation_id="health_ready")
def ready(response: Response, db: Session = Depends(get_db)):
    try:
        versions = set(db.scalars(text("SELECT version_num FROM alembic_version")))
        if versions != EXPECTED:
            response.status_code = 503
            return {"status": "schema_not_ready"}
    except Exception:  # noqa: BLE001
        response.status_code = 503
        return {"status": "unavailable"}
    return {"status": "ok"}
