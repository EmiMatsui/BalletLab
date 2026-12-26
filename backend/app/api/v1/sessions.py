import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Header, Query, Request

from app.core.auth import AUTH_ERRORS, CurrentUser
from app.core.db import SessionDep
from app.core.errors import ErrorResponse
from app.schemas.analysis import AnalysisOut
from app.schemas.media import AssetOut
from app.schemas.practice import (
    AttemptCreate,
    AttemptDetail,
    AttemptList,
    AttemptOut,
    SessionCreate,
    SessionOut,
    SessionPage,
    SessionSummary,
    SessionUpdate,
)
from app.services import practice

NOT_FOUND: dict[int | str, dict[str, Any]] = {404: {"model": ErrorResponse}}
CONFLICT: dict[int | str, dict[str, Any]] = {**NOT_FOUND, 409: {"model": ErrorResponse}}

router = APIRouter(prefix="/sessions", tags=["practice"], responses=AUTH_ERRORS)


@router.get("")
def list_sessions(
    user: CurrentUser,
    db: SessionDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    cursor: Annotated[str | None, Query(max_length=200)] = None,
) -> SessionPage:
    rows, next_cursor = practice.list_sessions(db, user.id, limit, cursor)
    return SessionPage(
        items=[
            SessionSummary(
                **SessionOut.model_validate(row).model_dump(),
                attempt_count=attempts,
                video_count=videos,
            )
            for row, attempts, videos in rows
        ],
        next_cursor=next_cursor,
    )


@router.post("", status_code=201)
def create_session(
    user: CurrentUser,
    db: SessionDep,
    data: SessionCreate,
    idempotency_key: Annotated[uuid.UUID | None, Header()] = None,
) -> SessionOut:
    """Repeating a request with the same `Idempotency-Key` returns the first session."""
    return SessionOut.model_validate(practice.create_session(db, user.id, data, idempotency_key))


@router.get("/{session_id}", responses=NOT_FOUND)
def get_session(user: CurrentUser, db: SessionDep, session_id: uuid.UUID) -> SessionOut:
    return SessionOut.model_validate(practice.get_session(db, user.id, session_id))


@router.patch("/{session_id}", responses=CONFLICT)
def end_session(
    user: CurrentUser, db: SessionDep, session_id: uuid.UUID, data: SessionUpdate
) -> SessionOut:
    return SessionOut.model_validate(practice.end_session(db, user.id, session_id, data))


@router.delete("/{session_id}", status_code=204, responses=NOT_FOUND)
def delete_session(
    request: Request, user: CurrentUser, db: SessionDep, session_id: uuid.UUID
) -> None:
    practice.delete_session(db, request.app.state.storage, user.id, session_id)


@router.get("/{session_id}/attempts", responses=NOT_FOUND)
def list_attempts(user: CurrentUser, db: SessionDep, session_id: uuid.UUID) -> AttemptList:
    rows = practice.list_attempts(db, user.id, session_id)
    return AttemptList(
        items=[
            AttemptDetail(
                **AttemptOut.model_validate(attempt).model_dump(),
                video=AssetOut.model_validate(video) if video else None,
                analysis=AnalysisOut.model_validate(run) if run else None,
            )
            for attempt, video, run in rows
        ]
    )


@router.post("/{session_id}/attempts", status_code=201, responses=CONFLICT)
def start_attempt(
    user: CurrentUser, db: SessionDep, session_id: uuid.UUID, data: AttemptCreate
) -> AttemptOut:
    return AttemptOut.model_validate(practice.start_attempt(db, user.id, session_id, data))
