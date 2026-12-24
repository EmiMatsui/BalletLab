from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from tests.conftest import app_for, sign_in
from tests.videos import make_video

pytestmark = pytest.mark.integration

ALICE = sign_in("alice")
VIDEO = make_video()
SessionFactory = Callable[[dict[str, str]], str]


def set_consent(client: TestClient, keep: bool) -> None:
    body = {"keep_raw_video": keep}
    assert client.patch("/api/v1/users/me/profile", headers=ALICE, json=body).status_code == 200


def finished_attempt(client: TestClient, session_id: str) -> str:
    attempt = client.post(
        f"/api/v1/sessions/{session_id}/attempts", headers=ALICE, json={"input_source": "upload"}
    ).json()["id"]
    client.patch(f"/api/v1/attempts/{attempt}", headers=ALICE, json={"status": "completed"})
    return str(attempt)


def register(client: TestClient, attempt: str, size: int = len(VIDEO)) -> Any:
    body = {"content_type": "video/mp4", "size_bytes": size}
    return client.post(f"/api/v1/attempts/{attempt}/assets", headers=ALICE, json=body)


def send(client: TestClient, asset: str, content: bytes | Iterator[bytes] = VIDEO) -> Any:
    return client.put(f"/api/v1/assets/{asset}/content", headers=ALICE, content=content)


def outcome(response: Any) -> tuple[int, str]:
    return response.status_code, response.json()["error"]["code"]


@pytest.fixture
def session_id(client: TestClient, new_session: SessionFactory) -> str:
    set_consent(client, True)
    return new_session(ALICE)


@pytest.fixture
def attempt(client: TestClient, session_id: str) -> str:
    return finished_attempt(client, session_id)


def test_keep_watch_and_delete(client: TestClient, attempt: str, video_folder: Path) -> None:
    asset = register(client, attempt).json()
    assert asset["state"] == "pending"
    assert register(client, attempt).json()["id"] == asset["id"]  # a retry is safe

    kept = send(client, asset["id"]).json()
    assert kept["state"] == "ready"
    assert kept["duration_ms"] == pytest.approx(1000, abs=110)
    assert "storage_key" not in kept
    assert outcome(send(client, asset["id"])) == (409, "ASSET_EXISTS")
    assert outcome(register(client, attempt)) == (409, "ASSET_EXISTS")

    url = f"/api/v1/assets/{asset['id']}/content"
    watched = client.get(url, headers=ALICE)
    assert watched.content == VIDEO
    assert watched.headers["content-type"] == "video/mp4"
    assert watched.headers["cache-control"] == "private, no-store"
    assert watched.headers["x-content-type-options"] == "nosniff"
    piece = client.get(url, headers=ALICE | {"Range": "bytes=4-7"})
    assert (piece.status_code, piece.content) == (206, b"ftyp")

    assert client.delete(f"/api/v1/assets/{asset['id']}", headers=ALICE).status_code == 204
    assert client.get(url, headers=ALICE).status_code == 404
    assert list(video_folder.iterdir()) == []


def test_nothing_is_accepted_without_consent(
    client: TestClient, attempt: str, video_folder: Path
) -> None:
    asset = register(client, attempt).json()["id"]
    set_consent(client, False)
    assert outcome(send(client, asset)) == (403, "CONSENT_REQUIRED")
    assert outcome(register(client, attempt)) == (403, "CONSENT_REQUIRED")
    assert list(video_folder.iterdir()) == []


@pytest.mark.parametrize("change", ["consent withdrawn", "session deleted"])
def test_change_of_mind_during_the_upload_wins(
    client: TestClient,
    session_id: str,
    attempt: str,
    video_folder: Path,
    monkeypatch: pytest.MonkeyPatch,
    change: str,
) -> None:
    from app.core.video import inspect_video

    def change_mind_then_inspect(*args: Any) -> Any:
        # Runs after the whole video has arrived and before it is kept.
        if change == "consent withdrawn":
            set_consent(client, False)
        else:
            deleted = client.delete(f"/api/v1/sessions/{session_id}", headers=ALICE)
            assert deleted.status_code == 204
        return inspect_video(*args)

    monkeypatch.setattr("app.api.v1.assets.inspect_video", change_mind_then_inspect)
    asset = register(client, attempt).json()["id"]
    expected = {
        "consent withdrawn": (403, "CONSENT_REQUIRED"),
        "session deleted": (404, "ASSET_NOT_FOUND"),
    }
    assert outcome(send(client, asset)) == expected[change]
    assert list(video_folder.iterdir()) == []


def test_deleting_a_session_deletes_its_videos(
    client: TestClient, session_id: str, attempt: str, video_folder: Path, migrated_database: str
) -> None:
    send(client, register(client, attempt).json()["id"])
    assert len(list(video_folder.iterdir())) == 1
    client.delete(f"/api/v1/sessions/{session_id}", headers=ALICE)
    assert list(video_folder.iterdir()) == []
    engine = create_engine(migrated_database)
    with engine.connect() as connection:
        assert connection.scalar(text("SELECT count(*) FROM media_assets")) == 0
    engine.dispose()


@pytest.mark.parametrize(
    ("content", "expected"),
    [
        (VIDEO[:-1], "SIZE_MISMATCH"),
        (VIDEO + b"x", "SIZE_MISMATCH"),
        (b"x" * len(VIDEO), "UNSUPPORTED_VIDEO"),
    ],
    ids=["too short", "too long", "not a video"],
)
def test_refused_uploads_leave_nothing_and_can_be_retried(
    client: TestClient, attempt: str, video_folder: Path, content: bytes, expected: str
) -> None:
    asset = register(client, attempt).json()["id"]
    # Sent in pieces, without announcing a length.
    pieces = (content[i : i + 1000] for i in range(0, len(content), 1000))
    assert outcome(send(client, asset, pieces)) == (422, expected)
    assert list(video_folder.iterdir()) == []
    assert send(client, asset).status_code == 200


def test_only_finished_attempts_can_have_a_video(client: TestClient, session_id: str) -> None:
    attempt = client.post(
        f"/api/v1/sessions/{session_id}/attempts", headers=ALICE, json={"input_source": "upload"}
    ).json()["id"]
    assert outcome(register(client, attempt)) == (409, "ATTEMPT_NOT_COMPLETED")


def test_size_limit_and_quota(
    migrated_database: str, auth_settings: dict[str, Any], tmp_path: Path
) -> None:
    app = app_for(
        migrated_database,
        asset_dir=tmp_path / "videos",
        max_video_bytes=1000,
        user_quota_bytes=1500,
        **auth_settings,
    )
    with TestClient(app) as client:
        set_consent(client, True)
        session = client.post(
            "/api/v1/sessions", headers=ALICE, json={"mode": "progress_review"}
        ).json()["id"]
        first, second = (finished_attempt(client, session) for _ in range(2))
        assert outcome(register(client, first, 1001)) == (413, "VIDEO_TOO_LARGE")
        asset = register(client, first, 1000).json()["id"]
        assert register(client, first, 900).status_code == 201  # replaces its own reservation
        assert outcome(register(client, second, 601)) == (409, "QUOTA_EXCEEDED")
        client.delete(f"/api/v1/assets/{asset}", headers=ALICE)
        assert register(client, second, 601).status_code == 201


def test_server_without_storage_says_so(
    migrated_database: str, auth_settings: dict[str, Any]
) -> None:
    with TestClient(app_for(migrated_database, **auth_settings)) as client:
        set_consent(client, True)
        session = client.post(
            "/api/v1/sessions", headers=ALICE, json={"mode": "progress_review"}
        ).json()["id"]
        response = register(client, finished_attempt(client, session))
        assert outcome(response) == (503, "STORAGE_NOT_CONFIGURED")
        assert client.delete(f"/api/v1/sessions/{session}", headers=ALICE).status_code == 204


def test_history_shows_attempts_and_only_videos_that_were_kept(
    client: TestClient, session_id: str
) -> None:
    kept, unfinished, plain = (finished_attempt(client, session_id) for _ in range(3))
    discarded = client.post(
        f"/api/v1/sessions/{session_id}/attempts", headers=ALICE, json={"input_source": "camera"}
    ).json()["id"]
    client.patch(f"/api/v1/attempts/{discarded}", headers=ALICE, json={"status": "discarded"})
    asset = register(client, kept).json()["id"]
    send(client, asset)
    register(client, unfinished)

    summary = client.get("/api/v1/sessions", headers=ALICE).json()["items"][0]
    assert (summary["attempt_count"], summary["video_count"]) == (3, 1)
    attempts = client.get(f"/api/v1/sessions/{session_id}/attempts", headers=ALICE).json()["items"]
    assert [(a["id"], a["video"] and a["video"]["id"]) for a in attempts] == [
        (kept, asset),
        (unfinished, None),
        (plain, None),
        (discarded, None),
    ]
