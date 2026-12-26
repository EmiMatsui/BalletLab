import threading
from collections.abc import Callable
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError

from motion_engine.plie import PlieSettings
from tests.conftest import sign_in

pytestmark = pytest.mark.integration

ALICE = sign_in("alice")
SessionFactory = Callable[[dict[str, str]], str]


def repetition(**changes: Any) -> dict[str, Any]:
    times = {"start_ms": 1000, "bottom_start_ms": 1800, "bottom_end_ms": 2000, "end_ms": 3000}
    return {**times, "max_bend_deg": 60.3, **changes}


LATER = {"start_ms": 3000, "bottom_start_ms": 4000, "bottom_end_ms": 4000, "end_ms": 5100}
RESULT = {
    "engine_version": PlieSettings().version,
    "model_version": "mediapipe-full-0.10.35",
    "legs": "both",
    "repetitions": [repetition(), repetition(**LATER, max_bend_deg=90.0)],
}


def set_consent(client: TestClient, keep: bool) -> None:
    body = {"keep_derived_data": keep}
    assert client.patch("/api/v1/users/me/profile", headers=ALICE, json=body).status_code == 200


def start(client: TestClient, session_id: str) -> str:
    url = f"/api/v1/sessions/{session_id}/attempts"
    return str(client.post(url, headers=ALICE, json={"input_source": "upload"}).json()["id"])


def end(client: TestClient, attempt: str, status: str = "completed") -> None:
    client.patch(f"/api/v1/attempts/{attempt}", headers=ALICE, json={"status": status})


def save(client: TestClient, attempt: str, result: Any = RESULT) -> Any:
    return client.post(f"/api/v1/attempts/{attempt}/analysis-runs", headers=ALICE, json=result)


def saved(client: TestClient, session_id: str) -> list[Any]:
    url = f"/api/v1/sessions/{session_id}/attempts"
    return [a["analysis"] for a in client.get(url, headers=ALICE).json()["items"]]


def outcome(response: Any) -> tuple[int, str]:
    return response.status_code, response.json()["error"]["code"]


@pytest.fixture
def session_id(client: TestClient, new_session: SessionFactory) -> str:
    set_consent(client, True)
    return new_session(ALICE)


@pytest.fixture
def attempt(client: TestClient, session_id: str) -> str:
    attempt = start(client, session_id)
    end(client, attempt)
    return attempt


def test_save_find_and_delete(client: TestClient, session_id: str, attempt: str) -> None:
    response = save(client, attempt)
    assert response.status_code == 201
    run = response.json()
    assert {name: run[name] for name in RESULT} == RESULT
    assert run["execution_mode"] == "browser"

    none_found = start(client, session_id)
    end(client, none_found)
    save(client, none_found, RESULT | {"repetitions": []})
    end(client, start(client, session_id))  # never measured
    first, second, third = saved(client, session_id)
    assert first == run
    assert second["repetitions"] == []
    assert third is None

    url = f"/api/v1/analysis-runs/{run['id']}"
    assert client.delete(url, headers=ALICE).status_code == 204
    assert client.delete(url, headers=ALICE).status_code == 404
    assert saved(client, session_id)[0] is None
    assert save(client, attempt).status_code == 201  # deleting does not block saving again


def test_repeating_is_safe_but_a_result_never_changes(
    client: TestClient, session_id: str, attempt: str
) -> None:
    run = save(client, attempt).json()
    again = save(client, attempt)
    assert (again.status_code, again.json()) == (201, run)
    for changed in (
        RESULT | {"legs": "left"},
        RESULT | {"model_version": "other"},
        RESULT | {"repetitions": [repetition()]},
        RESULT | {"repetitions": [repetition(max_bend_deg=61), RESULT["repetitions"][1]]},
    ):
        assert outcome(save(client, attempt, changed)) == (409, "RESULT_EXISTS")
    assert saved(client, session_id) == [run]


def test_simultaneous_repeats_save_one_result(
    client: TestClient, migrated_database: str, session_id: str, attempt: str
) -> None:
    engine = create_engine(migrated_database)
    waiting = text(
        "SELECT count(*) FROM pg_stat_activity"
        " WHERE datname = current_database() AND wait_event_type = 'Lock'"
    )
    answers: list[Any] = []
    threads = [
        threading.Thread(target=lambda: answers.append(save(client, attempt))) for _ in range(2)
    ]
    with engine.connect() as holder, engine.connect() as watcher:
        holder.execute(
            text("SELECT 1 FROM practice_sessions WHERE id = :id FOR UPDATE"), {"id": session_id}
        )
        for thread in threads:
            thread.start()
        while watcher.execute(waiting).scalar_one() < 2 and all(t.is_alive() for t in threads):
            watcher.rollback()  # activity is only refreshed in a new transaction
        holder.rollback()
        for thread in threads:
            thread.join()
    engine.dispose()
    assert [a.status_code for a in answers] == [201, 201]
    assert answers[0].json() == answers[1].json()


def test_nothing_is_saved_without_permission(
    client: TestClient, session_id: str, attempt: str
) -> None:
    set_consent(client, False)
    client.patch("/api/v1/users/me/profile", headers=ALICE, json={"keep_raw_video": True})
    assert outcome(save(client, attempt)) == (403, "CONSENT_REQUIRED")
    assert saved(client, session_id) == [None]


def test_turning_saving_off_keeps_earlier_results_deletable(
    client: TestClient, session_id: str, attempt: str
) -> None:
    run = save(client, attempt).json()
    set_consent(client, False)
    assert saved(client, session_id) == [run]
    url = f"/api/v1/analysis-runs/{run['id']}"
    assert client.delete(url, headers=ALICE).status_code == 204


def test_only_finished_plie_attempts_can_have_a_result(client: TestClient, session_id: str) -> None:
    unfinished = start(client, session_id)
    assert outcome(save(client, unfinished)) == (409, "ATTEMPT_NOT_COMPLETED")
    end(client, unfinished, "discarded")
    assert outcome(save(client, unfinished)) == (409, "ATTEMPT_NOT_COMPLETED")

    review = client.post("/api/v1/sessions", headers=ALICE, json={"mode": "progress_review"})
    other = start(client, review.json()["id"])
    end(client, other)
    assert outcome(save(client, other)) == (409, "NOT_MEASURABLE")

    # Tendus are measured in the browser, but the table for results only fits pliés.
    items = client.get("/api/v1/techniques").json()["items"]
    tendu = next(t["id"] for t in items if t["slug"] == "tendu")
    data = {"mode": "technique_lab", "technique_id": tendu}
    practice = client.post("/api/v1/sessions", headers=ALICE, json=data)
    attempt = start(client, practice.json()["id"])
    end(client, attempt)
    assert outcome(save(client, attempt)) == (409, "NOT_MEASURABLE")


def test_results_from_another_version_are_refused(client: TestClient, attempt: str) -> None:
    old = RESULT | {"engine_version": "0"}
    assert outcome(save(client, attempt, old)) == (409, "ENGINE_VERSION_MISMATCH")


def test_progress_is_newest_first_private_and_can_be_erased(
    client: TestClient, session_id: str, attempt: str, new_session: SessionFactory
) -> None:
    bob = sign_in("bob")
    client.patch("/api/v1/users/me/profile", headers=bob, json={"keep_derived_data": True})
    url = f"/api/v1/sessions/{new_session(bob)}/attempts"
    his = client.post(url, headers=bob, json={"input_source": "upload"}).json()["id"]
    client.patch(f"/api/v1/attempts/{his}", headers=bob, json={"status": "completed"})
    client.post(f"/api/v1/attempts/{his}/analysis-runs", headers=bob, json=RESULT)

    first = save(client, attempt).json()
    later = start(client, session_id)
    end(client, later)
    second = save(client, later, RESULT | {"repetitions": []}).json()
    items = client.get("/api/v1/progress", headers=ALICE).json()["items"]
    assert [i["analysis"] for i in items] == [second, first]
    assert [i["attempt_ordinal"] for i in items] == [2, 1]
    assert {(i["session_id"], i["goal"]) for i in items} == {(session_id, "Keep heels down")}

    assert client.delete("/api/v1/analysis-runs", headers=ALICE).status_code == 204
    assert client.get("/api/v1/progress", headers=ALICE).json()["items"] == []
    assert saved(client, session_id) == [None, None]  # the attempts themselves stay
    assert len(client.get("/api/v1/progress", headers=bob).json()["items"]) == 1


@pytest.mark.parametrize(
    "changes",
    [
        {"landmarks": []},
        {"legs": "arms"},
        {"model_version": "<b>"},
        {"repetitions": [repetition(landmarks=[])]},
        {"repetitions": [repetition(start_ms=-1)]},
        {"repetitions": [repetition(bottom_start_ms=900)]},
        {"repetitions": [repetition(bottom_end_ms=1700)]},
        {"repetitions": [repetition(end_ms=1900)]},
        {"repetitions": [repetition(**dict.fromkeys(LATER, 1000))]},
        {"repetitions": [repetition(max_bend_deg=0)]},
        {"repetitions": [repetition(max_bend_deg=181)]},
        {"repetitions": [repetition(max_bend_deg="NaN")]},
        {"repetitions": [repetition(), repetition()]},
    ],
)
def test_impossible_results_are_refused(
    client: TestClient, session_id: str, attempt: str, changes: dict[str, Any]
) -> None:
    assert save(client, attempt, RESULT | changes).status_code == 422
    assert saved(client, session_id) == [None]


def test_the_database_protects_results_by_itself(
    client: TestClient, migrated_database: str, session_id: str, attempt: str
) -> None:
    run = save(client, attempt).json()
    engine = create_engine(migrated_database)
    for statement, constraint in (
        ("UPDATE analysis_runs SET execution_mode = 'guess'", "ck_analysis_runs_execution_mode"),
        ("UPDATE analysis_runs SET legs = 'arms'", "ck_analysis_runs_legs"),
        ("UPDATE repetitions SET end_ms = start_ms", "ck_repetitions_times_in_order"),
        ("UPDATE repetitions SET max_bend_deg = 'NaN'", "ck_repetitions_max_bend_deg"),
        ("UPDATE repetitions SET ordinal = -ordinal", "ck_repetitions_ordinal"),
        (
            "INSERT INTO analysis_runs (attempt_id, execution_mode, engine_version, model_version,"
            " legs) SELECT attempt_id, execution_mode, engine_version, model_version, legs"
            " FROM analysis_runs",
            "uq_analysis_runs_attempt_id",
        ),
    ):
        with pytest.raises(IntegrityError, match=constraint), engine.begin() as connection:
            connection.execute(text(statement))
    assert saved(client, session_id) == [run]

    client.delete(f"/api/v1/sessions/{session_id}", headers=ALICE)
    with engine.connect() as connection:
        for table in ("analysis_runs", "repetitions"):
            rows = connection.execute(text(f"SELECT count(*) FROM {table}"))  # noqa: S608
            assert rows.scalar_one() == 0
    engine.dispose()


def test_erasing_waits_for_a_result_that_is_being_saved(
    client: TestClient, migrated_database: str, session_id: str, attempt: str
) -> None:
    engine = create_engine(migrated_database)
    waiting = text(
        "SELECT count(*) FROM pg_stat_activity"
        " WHERE datname = current_database() AND wait_event_type = 'Lock'"
    )
    answers: list[int] = []
    erase = threading.Thread(
        target=lambda: answers.append(
            client.delete("/api/v1/analysis-runs", headers=ALICE).status_code
        )
    )
    with engine.connect() as saving, engine.connect() as watcher:
        saving.execute(
            text("SELECT 1 FROM practice_sessions WHERE id = :id FOR UPDATE"), {"id": session_id}
        )
        saving.execute(
            text(
                "INSERT INTO analysis_runs"
                " (attempt_id, execution_mode, engine_version, model_version, legs)"
                " VALUES (:id, 'browser', '1', 'm', 'both')"
            ),
            {"id": attempt},
        )
        erase.start()
        while watcher.execute(waiting).scalar_one() < 1 and erase.is_alive():
            watcher.rollback()
        saving.commit()
        erase.join()
    engine.dispose()
    assert answers == [204]
    assert saved(client, session_id) == [None]


def test_progress_sends_only_the_newest(
    client: TestClient, session_id: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.services.analysis.PROGRESS_LIMIT", 2)
    for _ in range(3):
        attempt = start(client, session_id)
        end(client, attempt)
        save(client, attempt)
    items = client.get("/api/v1/progress", headers=ALICE).json()["items"]
    assert [i["attempt_ordinal"] for i in items] == [3, 2]
