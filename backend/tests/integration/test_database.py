import uuid
from typing import Any

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import IntegrityError

from motion_engine.plie import PlieSettings
from tests.conftest import app_for, sign_in

pytestmark = pytest.mark.integration


def test_ready_when_migrated(client: TestClient) -> None:
    assert client.get("/readyz").status_code == 200


def test_not_ready_before_migrations(empty_database: str) -> None:
    with TestClient(app_for(empty_database)) as client:
        response = client.get("/readyz")
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "SCHEMA_OUT_OF_DATE"


def test_migrations_reverse_and_match_the_models(
    migrated_database: str, alembic_config: Config
) -> None:
    command.check(alembic_config)  # raises if the models and migrations differ
    command.downgrade(alembic_config, "base")
    engine = create_engine(migrated_database)
    assert inspect(engine).get_table_names() == ["alembic_version"]
    engine.dispose()
    command.upgrade(alembic_config, "head")


def test_measurable_techniques_are_listed_as_experimental(client: TestClient) -> None:
    items = client.get("/api/v1/techniques").json()["items"]
    assert sorted((t["slug"], t["name"], t["status"]) for t in items) == [
        ("battement", "Grand battement", "experimental"),
        ("plie", "Plié", "experimental"),
        ("releve", "Relevé", "experimental"),
        ("retire", "Retiré", "experimental"),
        ("tendu", "Tendu", "experimental"),
    ]
    versions = {t["slug"]: t["config_version"] for t in items}
    assert set(versions.values()) == {PlieSettings().version}
    assert client.get(f"/api/v1/techniques/{items[0]['id']}").json() == items[0]


def test_undoing_the_new_techniques_keeps_the_practice_with_them(
    client: TestClient, alembic_config: Config
) -> None:
    def tendu() -> dict[str, Any]:
        items: list[dict[str, Any]] = client.get("/api/v1/techniques").json()["items"]
        return next(t for t in items if t["slug"] == "tendu")

    before = tendu()
    data = {"mode": "technique_lab", "technique_id": before["id"]}
    session = client.post("/api/v1/sessions", headers=sign_in("alice"), json=data).json()["id"]
    command.downgrade(alembic_config, "0007")
    assert tendu() == before | {"status": "planned", "config_version": None}
    command.upgrade(alembic_config, "head")
    assert tendu() == before
    kept = client.get(f"/api/v1/sessions/{session}", headers=sign_in("alice")).json()
    assert kept["technique_id"] == before["id"]


def test_unknown_technique_is_404(client: TestClient) -> None:
    response = client.get(f"/api/v1/techniques/{uuid.uuid4()}")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "TECHNIQUE_NOT_FOUND"


@pytest.mark.parametrize(
    ("values", "constraint"),
    [
        ("'plie', 'Duplicate', 'planned', NULL", "uq_techniques_slug"),
        ("'other', 'Other', 'finished', '1'", "ck_techniques_status"),
        ("'other', 'Other', 'validated', NULL", "ck_techniques_config_required"),
    ],
)
def test_database_rejects_invalid_techniques(
    migrated_database: str, values: str, constraint: str
) -> None:
    engine = create_engine(migrated_database)
    statement = f"INSERT INTO techniques (slug, name, status, config_version) VALUES ({values})"  # noqa: S608
    with pytest.raises(IntegrityError, match=constraint), engine.begin() as connection:
        connection.execute(text(statement))
    engine.dispose()
