import json
import logging

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import Settings
from app.core.observability import JsonFormatter
from tests.conftest import UNREACHABLE_DB, app_for


def test_liveness_does_not_depend_on_the_database(offline_client: TestClient) -> None:
    assert offline_client.get("/healthz").json() == {"status": "ok"}


@pytest.mark.parametrize("path", ["/readyz", "/api/v1/techniques"])
def test_database_outage_is_a_retryable_503(offline_client: TestClient, path: str) -> None:
    response = offline_client.get(path)
    assert response.status_code == 503
    assert response.json()["error"] == {
        "code": "DATABASE_UNAVAILABLE",
        "message": "The database is unavailable.",
        "retryable": True,
    }


def test_capabilities_do_not_advertise_unbuilt_features(offline_client: TestClient) -> None:
    body = offline_client.get("/api/v1/capabilities").json()
    assert body["profile"] == "full_local"
    assert body["analysis"] == {"browser": True, "server": False}
    assert body["video"]["storage"] is False
    assert body["coach"] == {"explanations": False}
    available = {mode["id"]: mode["available"] for mode in body["practice_modes"]}
    assert available == {
        "technique_lab": True,
        "performance_review": True,
        "reference_comparison": True,
        "progress_review": True,
    }


def test_safe_request_id_is_echoed_in_header_and_error_body(offline_client: TestClient) -> None:
    response = offline_client.get("/missing", headers={"X-Request-ID": "trace-1234"})
    assert response.status_code == 404
    assert response.headers["X-Request-ID"] == "trace-1234"
    assert response.json()["request_id"] == "trace-1234"


@pytest.mark.parametrize("unsafe", ["short", "x" * 65, 'abc"defgh', "has spaces in it"])
def test_unsafe_request_id_is_replaced(offline_client: TestClient, unsafe: str) -> None:
    returned = offline_client.get("/healthz", headers={"X-Request-ID": unsafe}).headers[
        "X-Request-ID"
    ]
    assert returned != unsafe
    assert len(returned) == 32


def test_validation_error_names_field_without_echoing_value(offline_client: TestClient) -> None:
    response = offline_client.get("/api/v1/techniques/not-a-uuid")
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert "technique_id" in response.json()["error"]["message"]
    assert "not-a-uuid" not in response.text


def test_unhandled_exception_does_not_leak_details() -> None:
    app = app_for(UNREACHABLE_DB)

    @app.get("/boom")
    def boom() -> None:
        raise RuntimeError("secret internal detail")

    with TestClient(app) as client:
        response = client.get("/boom")
    assert response.status_code == 500
    assert response.json()["error"]["code"] == "INTERNAL_ERROR"
    assert response.json()["request_id"] == response.headers["X-Request-ID"]
    assert "secret" not in response.text


def test_log_lines_are_json_with_known_fields_only() -> None:
    record = logging.makeLogRecord({"msg": "request", "status": 200, "authorization": "secret"})
    entry = json.loads(JsonFormatter().format(record))
    assert entry["event"] == "request"
    assert entry["status"] == 200
    assert "authorization" not in entry


def test_missing_database_url_fails_at_startup(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("BALLET_DATABASE_URL", raising=False)
    with pytest.raises(ValidationError, match="database_url"):
        Settings()
