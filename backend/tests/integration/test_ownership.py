"""One user can never see or change another user's data."""

from collections.abc import Callable
from typing import Any

import pytest
from fastapi.testclient import TestClient

from tests.conftest import sign_in
from tests.integration.test_analysis import RESULT

pytestmark = pytest.mark.integration

ALICE, BOB = sign_in("alice"), sign_in("bob")
SessionFactory = Callable[[dict[str, str]], str]


def test_other_users_resources_look_exactly_like_missing_ones(
    client: TestClient, new_session: SessionFactory
) -> None:
    session_id = new_session(ALICE)
    session = f"/api/v1/sessions/{session_id}"
    attempt = client.post(
        f"{session}/attempts", headers=ALICE, json={"input_source": "camera"}
    ).json()
    client.patch(f"/api/v1/attempts/{attempt['id']}", headers=ALICE, json={"status": "completed"})
    attempt = client.get(f"{session}/attempts", headers=ALICE).json()["items"][0]
    consents = {"keep_raw_video": True, "keep_derived_data": True}
    for user in (ALICE, BOB):  # so that only ownership can be the reason for refusing Bob
        client.patch("/api/v1/users/me/profile", headers=user, json=consents)
    announced = {"content_type": "video/mp4", "size_bytes": 5}
    assets = f"/api/v1/attempts/{attempt['id']}/assets"
    asset = client.post(assets, headers=ALICE, json=announced).json()
    runs = f"/api/v1/attempts/{attempt['id']}/analysis-runs"
    run = client.post(runs, headers=ALICE, json=RESULT).json()
    attempt = client.get(f"{session}/attempts", headers=ALICE).json()["items"][0]
    assert attempt["analysis"] == run
    before = client.get(session, headers=ALICE).json()
    missing = "00000000-0000-0000-0000-000000000000"

    requests: list[tuple[str, str, dict[str, Any] | None]] = [
        ("GET", "/api/v1/sessions/{session}", None),
        ("PATCH", "/api/v1/sessions/{session}", {"status": "cancelled"}),
        ("DELETE", "/api/v1/sessions/{session}", None),
        ("GET", "/api/v1/sessions/{session}/attempts", None),
        ("POST", "/api/v1/sessions/{session}/attempts", {"input_source": "camera"}),
        ("PATCH", "/api/v1/attempts/{attempt}", {"status": "discarded"}),
        ("GET", "/api/v1/attempts/{attempt}/assets", None),
        ("POST", "/api/v1/attempts/{attempt}/assets", announced),
        ("PUT", "/api/v1/assets/{asset}/content", None),
        ("GET", "/api/v1/assets/{asset}/content", None),
        ("DELETE", "/api/v1/assets/{asset}", None),
        ("POST", "/api/v1/attempts/{attempt}/analysis-runs", RESULT),
        ("DELETE", "/api/v1/analysis-runs/{analysis_run}", None),
    ]
    # If a new endpoint takes an ID, it must be added to the list above.
    with_ids = {
        (method.upper(), path.replace("_id}", "}"))
        for path, operations in client.get("/openapi.json").json()["paths"].items()
        for method in operations
        if "{" in path and "technique" not in path
    }
    assert with_ids == {(method, path) for method, path, _ in requests}

    for method, path, body in requests:
        ids = {"session": session_id, "attempt": attempt["id"], "asset": asset["id"]}
        ids["analysis_run"] = run["id"]
        theirs = path.format(**ids)
        nobodys = path.format(**dict.fromkeys(ids, missing))
        answers = [client.request(method, p, headers=BOB, json=body) for p in (theirs, nobodys)]
        assert [a.status_code for a in answers] == [404, 404], f"{method} {path}"
        assert answers[0].json()["error"] == answers[1].json()["error"]

    assert client.get(session, headers=ALICE).json() == before
    assert client.get(f"{session}/attempts", headers=ALICE).json()["items"] == [attempt]
    assert client.get(assets, headers=ALICE).json()["items"] == [asset]


def test_lists_and_profiles_are_separate(client: TestClient, new_session: SessionFactory) -> None:
    session_id = new_session(ALICE)
    client.patch("/api/v1/users/me/profile", headers=ALICE, json={"goals": ["Balance"]})
    mine = client.get("/api/v1/sessions", headers=ALICE).json()["items"]
    assert [s["id"] for s in mine] == [session_id]
    assert client.get("/api/v1/sessions", headers=BOB).json()["items"] == []
    assert client.get("/api/v1/users/me/profile", headers=BOB).json()["goals"] == []


def test_a_cursor_from_another_user_reveals_nothing(
    client: TestClient, new_session: SessionFactory
) -> None:
    for _ in range(2):
        new_session(ALICE)
    cursor = client.get("/api/v1/sessions?limit=1", headers=ALICE).json()["next_cursor"]
    page = client.get("/api/v1/sessions", headers=BOB, params={"cursor": cursor}).json()
    assert page == {"items": [], "next_cursor": None}


def test_owner_cannot_be_chosen_in_the_request(client: TestClient) -> None:
    alice_id = client.get("/api/v1/users/me", headers=ALICE).json()["id"]
    body = {"mode": "progress_review", "user_id": alice_id}
    assert client.post("/api/v1/sessions", headers=BOB, json=body).status_code == 422


def test_same_subject_from_another_issuer_is_another_user(migrated_database: str) -> None:
    from sqlalchemy import create_engine
    from sqlalchemy.orm import Session

    from app.core.auth import Identity, find_or_create_user

    engine = create_engine(migrated_database)
    with Session(engine) as db:
        first = find_or_create_user(db, Identity("https://a.test", "alice", 0))
        second = find_or_create_user(db, Identity("https://b.test", "alice", 0))
        assert first.id != second.id
    engine.dispose()
