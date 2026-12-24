"""Liveness and readiness are separate questions.

/healthz: is the process running? Never touches the database, so a database
          outage does not make a platform restart a healthy API.
/readyz:  can it serve requests? The database must answer and have the schema
          this code was written for.
"""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from fastapi import APIRouter
from pydantic import BaseModel

from app.core.db import SessionDep
from app.core.errors import ApiError, ErrorResponse

BACKEND_ROOT = Path(__file__).resolve().parents[2]
router = APIRouter(tags=["health"])


class Health(BaseModel):
    status: Literal["ok"] = "ok"


@lru_cache  # the migration files cannot change while the process runs
def expected_revision() -> str | None:
    config = Config(BACKEND_ROOT / "alembic.ini")
    return ScriptDirectory.from_config(config).get_current_head()


@router.get("/healthz")
def healthz() -> Health:
    return Health()


@router.get("/readyz", responses={503: {"model": ErrorResponse}})
def readyz(session: SessionDep) -> Health:
    current = MigrationContext.configure(session.connection()).get_current_revision()
    if current != expected_revision():
        raise ApiError(
            503, "SCHEMA_OUT_OF_DATE", "Database migrations have not been applied.", retryable=True
        )
    return Health()
