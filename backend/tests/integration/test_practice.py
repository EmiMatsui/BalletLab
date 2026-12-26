import base64
import time
import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Connection, create_engine, text

from tests.conftest import ISSUER, sign_in

pytestmark = pytest.mark.integration

ALICE = sign_in("alice")
CAMERA = {"input_source": "camera"}
SessionFactory = Callable[[dict[str, str]], str]


def error_code(response: object) -> str:
    return str(response.json()["error"]["code"])  # type: ignore[attr-defined]


def wait_until_blocked(connection: Connection, count: int) -> None:
    """Wait until this many other connections are queued behind a lock."""
    query = text(
        "SELECT count(*) FROM pg_stat_activity"
        " WHERE datname = current_database() AND wait_event_type = 'Lock'"
    )
    deadline = time.monotonic() + 10
    while connection.scalar(query) != count:
        assert time.monotonic() < deadline, "the requests never waited for the lock"
        time.sleep(0.02)


def test_simultaneous_first_requests_share_one_account(
    client: TestClient, migrated_database: str
) -> None:
    engine = create_engine(migrated_database)
    with ThreadPoolExecutor(1) as pool, engine.connect() as rival, engine.connect() as watcher:
        # A rival request has inserted the same account but not committed yet.
        rival_id = rival.scalar(
            text(
                "INSERT INTO users (auth_issuer, auth_provider_subject)"
                " VALUES (:issuer, 'alice') RETURNING id"
            ),
            {"issuer": ISSUER},
        )
        request = pool.submit(client.get, "/api/v1/users/me", headers=ALICE)
        wait_until_blocked(watcher.execution_options(isolation_level="AUTOCOMMIT"), 1)
        rival.commit()
        assert request.result().json()["id"] == str(rival_id)
    engine.dispose()


def test_nothing_is_kept_by_default(client: TestClient) -> None:
    profile = client.get("/api/v1/users/me/profile", headers=ALICE).json()
    assert profile["keep_raw_video"] is False
    assert profile["keep_derived_data"] is False


def test_profile_changes_only_the_fields_sent(client: TestClient) -> None:
    url = "/api/v1/users/me/profile"
    first = {"experience_level": "beginner", "goals": ["  Balance "], "spoken_cues": True}
    client.patch(url, headers=ALICE, json=first)
    client.patch(url, headers=ALICE, json={"keep_derived_data": True, "experience_level": None})
    profile = client.get(url, headers=ALICE).json()
    profile.pop("updated_at")
    assert profile == {
        "experience_level": None,
        "goals": ["Balance"],
        "spoken_cues": True,
        "keep_raw_video": False,
        "keep_derived_data": True,
    }


@pytest.mark.parametrize(
    "body",
    [
        {"keep_raw_video": None},
        {"goals": None},
        {"goals": [" "]},
        {"goals": ["x"] * 11},
        {"experience_level": "expert"},
        {"is_admin": True},
    ],
    ids=str,
)
def test_invalid_profile_changes_are_refused(client: TestClient, body: dict[str, object]) -> None:
    response = client.patch("/api/v1/users/me/profile", headers=ALICE, json=body)
    assert response.status_code == 422


def test_practice_from_start_to_finish(client: TestClient, new_session: SessionFactory) -> None:
    session = f"/api/v1/sessions/{new_session(ALICE)}"
    assert client.get(session, headers=ALICE).json()["status"] == "created"

    first = client.post(f"{session}/attempts", headers=ALICE, json=CAMERA).json()
    assert (first["ordinal"], first["status"]) == (1, "in_progress")
    active = client.get(session, headers=ALICE).json()
    assert active["status"] == "active"
    assert active["started_at"] is not None

    # Only one attempt at a time, and the session cannot end during it.
    for response in (
        client.post(f"{session}/attempts", headers=ALICE, json=CAMERA),
        client.patch(session, headers=ALICE, json={"status": "completed"}),
    ):
        assert (response.status_code, error_code(response)) == (409, "ATTEMPT_IN_PROGRESS")

    attempt = f"/api/v1/attempts/{first['id']}"
    done = client.patch(attempt, headers=ALICE, json={"status": "completed"})
    assert done.json()["ended_at"] is not None
    repeated = client.patch(attempt, headers=ALICE, json={"status": "completed"})
    assert repeated.json() == done.json()
    changed = client.patch(attempt, headers=ALICE, json={"status": "discarded"})
    assert (changed.status_code, error_code(changed)) == (409, "ATTEMPT_ENDED")

    second = client.post(f"{session}/attempts", headers=ALICE, json={"input_source": "upload"})
    assert second.json()["ordinal"] == 2
    client.patch(
        f"/api/v1/attempts/{second.json()['id']}", headers=ALICE, json={"status": "discarded"}
    )

    ended = client.patch(session, headers=ALICE, json={"status": "completed"})
    assert ended.json()["ended_at"] is not None
    assert client.patch(session, headers=ALICE, json={"status": "completed"}).json() == ended.json()
    for response in (
        client.post(f"{session}/attempts", headers=ALICE, json=CAMERA),
        client.patch(session, headers=ALICE, json={"status": "cancelled"}),
    ):
        assert (response.status_code, error_code(response)) == (409, "SESSION_ENDED")


def test_simultaneous_starts_create_one_attempt(
    client: TestClient, new_session: SessionFactory, migrated_database: str
) -> None:
    session_id = new_session(ALICE)
    url = f"/api/v1/sessions/{session_id}/attempts"
    engine = create_engine(migrated_database)
    with ThreadPoolExecutor(2) as pool, engine.connect() as holder, engine.connect() as watcher:
        # Hold the session's row so both requests are certain to overlap.
        holder.execute(
            text("SELECT 1 FROM practice_sessions WHERE id = :id FOR UPDATE"), {"id": session_id}
        )
        requests = [pool.submit(client.post, url, headers=ALICE, json=CAMERA) for _ in range(2)]
        wait_until_blocked(watcher.execution_options(isolation_level="AUTOCOMMIT"), 2)
        holder.rollback()
        assert sorted(r.result().status_code for r in requests) == [201, 409]
    engine.dispose()


def plie_session(client: TestClient, **changes: object) -> dict[str, object]:
    techniques = client.get("/api/v1/techniques").json()["items"]
    plie = next(t["id"] for t in techniques if t["slug"] == "plie")
    return {"mode": "technique_lab", "technique_id": plie, "goal": "Balance", **changes}


def test_repeated_create_returns_the_first_session(client: TestClient) -> None:
    url = "/api/v1/sessions"
    headers = ALICE | {"Idempotency-Key": str(uuid.uuid4())}
    body = plie_session(client)
    first = client.post(url, headers=headers, json=body)
    assert first.status_code == 201
    again = client.post(url, headers=headers, json=body)
    assert (again.status_code, again.json()) == (201, first.json())

    # The same key with another request is a client bug, not a repeat.
    changed = client.post(url, headers=headers, json=plie_session(client, goal="Turnout"))
    assert (changed.status_code, error_code(changed)) == (422, "IDEMPOTENCY_KEY_REUSED")
    assert client.get(f"{url}/{first.json()['id']}", headers=ALICE).json() == first.json()

    # A late repeat finds the session as it is now.
    client.post(f"{url}/{first.json()['id']}/attempts", headers=ALICE, json=CAMERA)
    late = client.post(url, headers=headers, json=body).json()
    assert (late["id"], late["status"]) == (first.json()["id"], "active")
    assert len(client.get(url, headers=ALICE).json()["items"]) == 1


def test_create_without_a_shared_key_makes_separate_sessions(client: TestClient) -> None:
    url = "/api/v1/sessions"
    body = plie_session(client)
    key = {"Idempotency-Key": str(uuid.uuid4())}
    bob = sign_in("bob")
    different = [
        ALICE,
        ALICE,
        ALICE | key,
        bob | key,
        ALICE | {"Idempotency-Key": str(uuid.uuid4())},
    ]
    ids = {client.post(url, headers=headers, json=body).json()["id"] for headers in different}
    assert len(ids) == 5
    assert len(client.get(url, headers=bob).json()["items"]) == 1
    bad = client.post(url, headers=ALICE | {"Idempotency-Key": "not-a-uuid"}, json=body)
    assert (bad.status_code, error_code(bad)) == (422, "VALIDATION_ERROR")


def test_simultaneous_repeats_create_one_session(
    client: TestClient, migrated_database: str
) -> None:
    user_id = client.get("/api/v1/users/me", headers=ALICE).json()["id"]
    body = plie_session(client)
    key = str(uuid.uuid4())
    headers = ALICE | {"Idempotency-Key": key}
    engine = create_engine(migrated_database)
    with ThreadPoolExecutor(2) as pool, engine.connect() as rival, engine.connect() as watcher:
        # An unfinished insert with this key makes both requests wait at the same point.
        rival.execute(
            text(
                "INSERT INTO practice_sessions (user_id, mode, technique_id, idempotency_key)"
                " VALUES (:user, 'technique_lab', :technique, :key)"
            ),
            {"user": user_id, "technique": body["technique_id"], "key": key},
        )
        requests = [
            pool.submit(client.post, "/api/v1/sessions", headers=headers, json=body)
            for _ in range(2)
        ]
        wait_until_blocked(watcher.execution_options(isolation_level="AUTOCOMMIT"), 2)
        rival.rollback()
        answers = [request.result() for request in requests]
    engine.dispose()
    assert [answer.status_code for answer in answers] == [201, 201]
    assert answers[0].json()["id"] == answers[1].json()["id"]
    assert len(client.get("/api/v1/sessions", headers=ALICE).json()["items"]) == 1


def test_delete_removes_the_session_and_its_attempts(
    client: TestClient, new_session: SessionFactory, migrated_database: str
) -> None:
    session = f"/api/v1/sessions/{new_session(ALICE)}"
    client.post(f"{session}/attempts", headers=ALICE, json=CAMERA)
    assert client.delete(session, headers=ALICE).status_code == 204
    assert client.get(session, headers=ALICE).status_code == 404
    engine = create_engine(migrated_database)
    with engine.connect() as connection:
        assert connection.scalar(text("SELECT count(*) FROM attempts")) == 0
    engine.dispose()


def test_pages_cover_everything_once_while_new_sessions_arrive(
    client: TestClient, new_session: SessionFactory
) -> None:
    created = [new_session(ALICE) for _ in range(5)]
    seen: list[str] = []
    params: dict[str, str | int] = {"limit": 2}
    while True:
        page = client.get("/api/v1/sessions", headers=ALICE, params=params).json()
        seen += [s["id"] for s in page["items"]]
        if page["next_cursor"] is None:
            break
        params["cursor"] = page["next_cursor"]
        new_session(ALICE)
    assert seen == created[::-1]


@pytest.mark.parametrize(
    "cursor",
    ["nonsense", "é", base64.urlsafe_b64encode(b"2026-01-01T00:00:00|" + b"0" * 32).decode()],
)
def test_bad_cursor_is_a_clear_error(client: TestClient, cursor: str) -> None:
    response = client.get("/api/v1/sessions", headers=ALICE, params={"cursor": cursor})
    assert (response.status_code, error_code(response)) == (422, "INVALID_CURSOR")


def test_session_needs_a_real_technique(client: TestClient) -> None:
    url = "/api/v1/sessions"
    assert client.post(url, headers=ALICE, json={"mode": "technique_lab"}).status_code == 422
    body = {"mode": "technique_lab", "technique_id": str(uuid.uuid4())}
    response = client.post(url, headers=ALICE, json=body)
    assert (response.status_code, error_code(response)) == (422, "UNKNOWN_TECHNIQUE")
