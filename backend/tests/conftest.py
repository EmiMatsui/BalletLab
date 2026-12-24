import os
import uuid
from collections.abc import Iterator

import psycopg
import pytest
from alembic import command
from alembic.config import Config
from fastapi import FastAPI
from fastapi.testclient import TestClient
from psycopg import sql
from pydantic import PostgresDsn
from sqlalchemy.engine import make_url

from app.api.health import BACKEND_ROOT
from app.core.config import Settings
from app.main import create_app

UNREACHABLE_DB = "postgresql+psycopg://nobody@127.0.0.1:1/none"


def app_for(database_url: str) -> FastAPI:
    return create_app(Settings(database_url=PostgresDsn(database_url), db_connect_timeout_s=1))


@pytest.fixture
def offline_client() -> Iterator[TestClient]:
    """An API whose database cannot be reached."""
    with TestClient(app_for(UNREACHABLE_DB)) as client:
        yield client


@pytest.fixture
def empty_database(monkeypatch: pytest.MonkeyPatch) -> Iterator[str]:
    """A brand-new database for one test, so tests never touch development data."""
    server = os.environ.get("TEST_DATABASE_URL")
    if not server:
        pytest.fail('Set TEST_DATABASE_URL, or run only unit tests: pytest -m "not integration"')
    url = make_url(server)
    name = f"ballet_test_{uuid.uuid4().hex}"
    admin = url.set(drivername="postgresql").render_as_string(hide_password=False)
    with psycopg.connect(admin, autocommit=True) as connection:
        connection.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
        test_url = url.set(database=name).render_as_string(hide_password=False)
        monkeypatch.setenv("BALLET_DATABASE_URL", test_url)
        yield test_url
        connection.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(name)))


@pytest.fixture
def alembic_config() -> Config:
    return Config(BACKEND_ROOT / "alembic.ini")


@pytest.fixture
def migrated_database(empty_database: str, alembic_config: Config) -> str:
    command.upgrade(alembic_config, "head")
    return empty_database


@pytest.fixture
def client(migrated_database: str) -> Iterator[TestClient]:
    with TestClient(app_for(migrated_database)) as client:
        yield client
