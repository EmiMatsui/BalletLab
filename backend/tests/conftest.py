import json
import os
import time
import uuid
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import jwt
import psycopg
import pytest
from alembic import command
from alembic.config import Config
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import FastAPI
from fastapi.testclient import TestClient
from jwt.algorithms import ECAlgorithm
from psycopg import sql
from pydantic import PostgresDsn
from sqlalchemy.engine import make_url

from app.api.health import BACKEND_ROOT
from app.core.config import Settings
from app.main import create_app

UNREACHABLE_DB = "postgresql+psycopg://nobody@127.0.0.1:1/none"


ISSUER = "https://issuer.test"
KEY_ID = "test-key"
# Made for this test run only.
SIGNING_KEY = ec.generate_private_key(ec.SECP256R1())
PUBLIC_KEYS = json.dumps(
    {"keys": [{**ECAlgorithm.to_jwk(SIGNING_KEY.public_key(), as_dict=True), "kid": KEY_ID}]}
)


def app_for(database_url: str, **settings: Any) -> FastAPI:
    return create_app(
        Settings(database_url=PostgresDsn(database_url), db_connect_timeout_s=1, **settings)
    )


def claims_for(subject: str, **changes: Any) -> dict[str, Any]:
    now = int(time.time())
    claims = {"iss": ISSUER, "aud": "authenticated", "sub": subject, "iat": now, "exp": now + 3600}
    return {k: v for k, v in (claims | changes).items() if v is not None}


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def sign_in(subject: str, **changes: Any) -> dict[str, str]:
    """Request headers for a signed-in user."""
    claims = claims_for(subject, **changes)
    return bearer(jwt.encode(claims, SIGNING_KEY, algorithm="ES256", headers={"kid": KEY_ID}))


@pytest.fixture
def auth_settings(tmp_path: Path) -> dict[str, Any]:
    keys = tmp_path / "jwks.json"
    keys.write_text(PUBLIC_KEYS)
    return {"auth_issuer": ISSUER, "auth_jwks_file": keys}


@pytest.fixture
def offline_client(auth_settings: dict[str, Any]) -> Iterator[TestClient]:
    """An API whose database cannot be reached."""
    with TestClient(app_for(UNREACHABLE_DB, **auth_settings)) as client:
        yield client


@contextmanager
def temporary_database(template: str = "template1") -> Iterator[str]:
    server = os.environ.get("TEST_DATABASE_URL")
    if not server:
        pytest.fail('Set TEST_DATABASE_URL, or run only unit tests: pytest -m "not integration"')
    url = make_url(server)
    name = sql.Identifier(f"ballet_test_{uuid.uuid4().hex}")
    admin = url.set(drivername="postgresql").render_as_string(hide_password=False)
    with psycopg.connect(admin, autocommit=True) as connection:
        connection.execute(
            sql.SQL("CREATE DATABASE {} TEMPLATE {}").format(name, sql.Identifier(template))
        )
        try:
            yield url.set(database=name.as_string().strip('"')).render_as_string(
                hide_password=False
            )
        finally:
            connection.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(name))


@pytest.fixture
def alembic_config() -> Config:
    return Config(BACKEND_ROOT / "alembic.ini")


@pytest.fixture
def empty_database(monkeypatch: pytest.MonkeyPatch) -> Iterator[str]:
    with temporary_database() as url:
        monkeypatch.setenv("BALLET_DATABASE_URL", url)
        yield url


@pytest.fixture(scope="session")
def migrated_template() -> Iterator[str]:
    """Migrated once per run. Each test gets its own copy, which is much faster."""
    with temporary_database() as url, pytest.MonkeyPatch.context() as patch:
        patch.setenv("BALLET_DATABASE_URL", url)
        command.upgrade(Config(BACKEND_ROOT / "alembic.ini"), "head")
        yield str(make_url(url).database)


@pytest.fixture
def migrated_database(migrated_template: str, monkeypatch: pytest.MonkeyPatch) -> Iterator[str]:
    """A brand-new database for one test, so tests never touch development data."""
    with temporary_database(migrated_template) as url:
        monkeypatch.setenv("BALLET_DATABASE_URL", url)
        yield url


@pytest.fixture
def video_folder(tmp_path: Path) -> Path:
    return tmp_path / "videos"


@pytest.fixture
def client(
    migrated_database: str, auth_settings: dict[str, Any], video_folder: Path
) -> Iterator[TestClient]:
    app = app_for(migrated_database, asset_dir=video_folder, **auth_settings)
    with TestClient(app) as client:
        yield client


@pytest.fixture
def new_session(client: TestClient) -> Callable[[dict[str, str]], str]:
    """Create a Plié session for a user and return its ID."""

    def create(headers: dict[str, str]) -> str:
        techniques = client.get("/api/v1/techniques").json()["items"]
        plie = next(t["id"] for t in techniques if t["slug"] == "plie")
        response = client.post(
            "/api/v1/sessions",
            headers=headers,
            json={"mode": "technique_lab", "technique_id": plie, "goal": "Keep heels down"},
        )
        assert response.status_code == 201, response.text
        return str(response.json()["id"])

    return create
