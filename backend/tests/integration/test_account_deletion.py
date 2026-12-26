import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text

from tests.conftest import app_for, sign_in
from tests.integration.test_analysis import RESULT
from tests.videos import make_video

pytestmark = pytest.mark.integration

ME = "/api/v1/users/me"
VIDEO = make_video()
SessionFactory = Callable[[dict[str, str]], str]
# Issued a little earlier, like the token of a page that has been open for a while.
ALICE = sign_in("alice", iat=int(time.time()) - 5)
BOB = sign_in("bob")
OWNED = [
    "users",
    "dancer_profiles",
    "practice_sessions",
    "attempts",
    "media_assets",
    "analysis_runs",
    "repetitions",
]


@pytest.fixture
def engine(migrated_database: str) -> Any:
    engine = create_engine(migrated_database)
    yield engine
    engine.dispose()


def rows(engine: Engine) -> dict[str, int]:
    with engine.connect() as db:
        return {
            table: db.execute(text(f"SELECT count(*) FROM {table}")).scalar_one()  # noqa: S608
            for table in OWNED
        }


def code(response: Any) -> str:
    return str(response.json()["error"]["code"])


def fill(client: TestClient, new_session: SessionFactory, user: dict[str, str]) -> str:
    """One of everything an account can own. Returns the attempt."""
    consents = {"keep_raw_video": True, "keep_derived_data": True}
    client.patch(f"{ME}/profile", headers=user, json=consents)
    session = new_session(user)
    attempt = client.post(
        f"/api/v1/sessions/{session}/attempts", headers=user, json={"input_source": "upload"}
    ).json()["id"]
    path = f"/api/v1/attempts/{attempt}"
    client.patch(path, headers=user, json={"status": "completed"})
    assert client.post(f"{path}/analysis-runs", headers=user, json=RESULT).status_code == 201
    announced = {"content_type": "video/mp4", "size_bytes": len(VIDEO)}
    asset = client.post(f"{path}/assets", headers=user, json=announced).json()["id"]
    sent = client.put(f"/api/v1/assets/{asset}/content", headers=user, content=VIDEO)
    assert sent.status_code == 200
    return str(attempt)


def test_everything_of_one_user_is_deleted_and_nothing_of_another(
    client: TestClient, new_session: SessionFactory, engine: Engine, video_folder: Path
) -> None:
    fill(client, new_session, BOB)
    only_bob, bobs_files = rows(engine), set(video_folder.iterdir())
    assert all(only_bob.values())  # so that no table is compared while empty
    fill(client, new_session, ALICE)
    assert len(set(video_folder.iterdir())) == 2

    assert client.delete(ME, headers=ALICE).status_code == 204
    assert rows(engine) == only_bob
    assert set(video_folder.iterdir()) == bobs_files
    assert len(client.get("/api/v1/progress", headers=BOB).json()["items"]) == 1


def test_every_table_with_an_owner_is_checked(engine: Engine) -> None:
    """A new table must be added to OWNED, or to the ones that belong to nobody."""
    with engine.connect() as db:
        tables = db.scalars(
            text("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'")
        ).all()
    assert set(tables) == {*OWNED, "account_deletions", "techniques", "alembic_version"}


def test_an_old_token_cannot_bring_the_account_back(
    client: TestClient, new_session: SessionFactory, engine: Engine
) -> None:
    new_session(ALICE)
    client.delete(ME, headers=ALICE)
    for method, path in (("GET", ME), ("GET", "/api/v1/sessions"), ("GET", f"{ME}/profile")):
        response = client.request(method, path, headers=ALICE)
        assert (response.status_code, code(response)) == (401, "ACCOUNT_DELETED")
        assert response.headers["WWW-Authenticate"] == "Bearer"
    assert client.delete(ME, headers=ALICE).status_code == 204  # a repeat is harmless
    assert rows(engine)["users"] == 0


def test_signing_in_again_starts_an_empty_account(
    client: TestClient, new_session: SessionFactory
) -> None:
    fill(client, new_session, ALICE)
    first = client.get(ME, headers=ALICE).json()["id"]
    client.delete(ME, headers=ALICE)
    again = sign_in("alice", iat=int(time.time()) + 2)  # within the allowed clock difference
    assert client.get(ME, headers=again).json()["id"] != first
    profile = client.get(f"{ME}/profile", headers=again).json()
    assert (profile["keep_raw_video"], profile["keep_derived_data"]) == (False, False)
    assert client.get("/api/v1/sessions", headers=again).json()["items"] == []


def test_a_second_deletion_counts_from_then_on(client: TestClient, engine: Engine) -> None:
    client.get(ME, headers=ALICE)
    client.delete(ME, headers=ALICE)
    with engine.begin() as db:
        db.execute(text("UPDATE account_deletions SET deleted_at = now() - interval '1 day'"))
    assert client.get(ME, headers=ALICE).status_code == 200  # now a later sign-in
    client.delete(ME, headers=ALICE)
    assert code(client.get(ME, headers=ALICE)) == "ACCOUNT_DELETED"


def test_the_record_does_not_name_the_user_and_is_forgotten(
    client: TestClient, engine: Engine
) -> None:
    old = "INSERT INTO account_deletions VALUES (:hash, now() - make_interval(days => :days))"
    with engine.begin() as db:
        db.execute(text(old), [{"hash": "old", "days": 9}, {"hash": "recent", "days": 7}])
    client.get(ME, headers=ALICE)
    client.delete(ME, headers=ALICE)
    with engine.connect() as db:
        hashes = set(db.scalars(text("SELECT identity_hash FROM account_deletions")))
    assert "recent" in hashes
    assert "old" not in hashes
    [mine] = hashes - {"recent"}
    assert len(mine) == 64
    assert "alice" not in mine


def test_an_upload_that_was_under_way_leaves_nothing(
    client: TestClient,
    new_session: SessionFactory,
    engine: Engine,
    video_folder: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.core.video import inspect_video

    def delete_then_inspect(*args: Any) -> Any:
        assert client.delete(ME, headers=ALICE).status_code == 204
        return inspect_video(*args)

    attempt = fill(client, new_session, ALICE)
    path = f"/api/v1/attempts/{attempt}/assets"
    kept = client.get(path, headers=ALICE).json()["items"][0]["id"]
    client.delete(f"/api/v1/assets/{kept}", headers=ALICE)
    announced = {"content_type": "video/mp4", "size_bytes": len(VIDEO)}
    asset = client.post(path, headers=ALICE, json=announced).json()["id"]
    monkeypatch.setattr("app.api.v1.assets.inspect_video", delete_then_inspect)
    late = client.put(f"/api/v1/assets/{asset}/content", headers=ALICE, content=VIDEO)
    assert (late.status_code, code(late)) == (404, "ASSET_NOT_FOUND")
    assert list(video_folder.iterdir()) == []
    assert not any(rows(engine).values())


def while_locked(engine: Engine, lock: str, change: str, request: Callable[[], Any]) -> Any:
    """Hold a lock until the request waits for it, then commit the change."""
    answers: list[Any] = []
    thread = threading.Thread(target=lambda: answers.append(request()))
    waiting = text(
        "SELECT count(*) FROM pg_stat_activity"
        " WHERE datname = current_database() AND wait_event_type = 'Lock'"
    )
    with engine.connect() as other, engine.connect() as watcher:
        other.execute(text(lock))
        thread.start()
        while watcher.execute(waiting).scalar_one() < 1:
            assert thread.is_alive(), "the request did not wait"
            watcher.rollback()
        other.execute(text(change))
        other.commit()
        thread.join()
    return answers[0]


def test_deleting_waits_for_a_video_that_is_being_kept(
    client: TestClient, new_session: SessionFactory, engine: Engine, video_folder: Path
) -> None:
    attempt = fill(client, new_session, ALICE)
    late = video_folder / ("a" * 32)
    late.write_bytes(b"late")
    answer = while_locked(
        engine,
        "SELECT 1 FROM practice_sessions FOR UPDATE",
        f"UPDATE media_assets SET storage_key = '{late.name}' WHERE attempt_id = '{attempt}'",  # noqa: S608
        lambda: client.delete(ME, headers=ALICE),
    )
    assert answer.status_code == 204
    assert not late.exists()
    assert not any(rows(engine).values())


def test_deleting_waits_for_a_session_that_is_being_created(
    client: TestClient, engine: Engine, video_folder: Path
) -> None:
    """Otherwise its video could be kept after the list of files to delete was read."""
    client.get(ME, headers=ALICE)
    late = video_folder / ("b" * 32)
    late.write_bytes(b"late")
    with_video = f"""
        WITH s AS (
            INSERT INTO practice_sessions (user_id, mode, status, started_at)
            SELECT id, 'progress_review', 'active', now() FROM users RETURNING id
        ), a AS (
            INSERT INTO attempts (session_id, ordinal, input_source, status, ended_at)
            SELECT id, 1, 'upload', 'completed', now() FROM s RETURNING id
        )
        INSERT INTO media_assets (attempt_id, storage_key, content_type, size_bytes)
        SELECT id, '{late.name}', 'video/mp4', 4 FROM a
    """  # noqa: S608
    answer = while_locked(engine, with_video, "SELECT 1", lambda: client.delete(ME, headers=ALICE))
    assert answer.status_code == 204
    assert not late.exists()
    assert not any(rows(engine).values())


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("POST", "/api/v1/sessions", {"mode": "progress_review"}),
        ("PATCH", f"{ME}/profile", {"goals": ["Balance"]}),
        ("DELETE", ME, None),
    ],
)
def test_requests_that_meet_a_deletion_get_a_clear_answer(
    client: TestClient, engine: Engine, method: str, path: str, body: dict[str, Any] | None
) -> None:
    client.get(ME, headers=ALICE)
    answer = while_locked(
        engine,
        "SELECT 1 FROM users JOIN dancer_profiles ON user_id = users.id FOR UPDATE",
        "DELETE FROM users",
        lambda: client.request(method, path, headers=ALICE, json=body),
    )
    if method == "DELETE":
        assert answer.status_code == 204
    else:
        assert (answer.status_code, code(answer)) == (401, "ACCOUNT_DELETED")
    assert rows(engine)["practice_sessions"] == 0


def test_a_failure_halfway_can_be_repeated(
    client: TestClient,
    new_session: SessionFactory,
    engine: Engine,
    video_folder: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fill(client, new_session, ALICE)
    before = rows(engine)

    def broken(*_: Any) -> None:
        raise OSError("disk")

    with monkeypatch.context() as patch:
        patch.setattr("app.core.storage.LocalStorage.delete", broken)
        assert client.delete(ME, headers=ALICE).status_code == 500
    assert rows(engine) == before
    assert client.delete(ME, headers=ALICE).status_code == 204
    assert not any(rows(engine).values())
    assert list(video_folder.iterdir()) == []


def test_videos_are_not_left_behind_by_a_server_without_storage(
    client: TestClient,
    new_session: SessionFactory,
    engine: Engine,
    migrated_database: str,
    auth_settings: dict[str, Any],
) -> None:
    fill(client, new_session, ALICE)
    with TestClient(app_for(migrated_database, **auth_settings)) as without:
        response = without.delete(ME, headers=ALICE)
        assert (response.status_code, code(response)) == (503, "STORAGE_NOT_CONFIGURED")
        assert rows(engine)["users"] == 1
        assert without.delete(ME, headers=BOB).status_code == 204  # has no videos
