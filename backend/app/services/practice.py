"""Rules for practice sessions and attempts.

Every function takes the signed-in user's ID and uses it in the query itself.
Someone else's session is therefore "not found", exactly like one that does
not exist.

Changes lock the session row first. Two requests for the same session then
run one after the other, so the checks below cannot be overtaken.
"""

import base64
import binascii
import uuid
from datetime import UTC, datetime

from sqlalchemy import func, select, tuple_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, selectinload

from app.core.auth import account_deleted
from app.core.errors import ApiError
from app.core.storage import LocalStorage
from app.models import AnalysisRun, Attempt, MediaAsset, PracticeSession, Technique, User
from app.schemas.practice import AttemptCreate, AttemptUpdate, SessionCreate, SessionUpdate
from app.services.media import delete_files

ENDED = ("completed", "cancelled")


def _session_not_found() -> ApiError:
    return ApiError(404, "SESSION_NOT_FOUND", "No practice session has this ID.")


def create_session(
    db: Session, user_id: uuid.UUID, data: SessionCreate, key: uuid.UUID | None
) -> PracticeSession:
    """Create a session, or return the one this user already created with this key."""
    if data.technique_id is not None and db.get(Technique, data.technique_id) is None:
        raise ApiError(422, "UNKNOWN_TECHNIQUE", "No technique has this ID.")
    # The insert needs this lock anyway. Asking first shows whether the account still exists.
    owner = select(User.id).where(User.id == user_id).with_for_update(read=True, key_share=True)
    if db.scalar(owner) is None:
        raise account_deleted()
    wanted = data.model_dump()
    new = insert(PracticeSession).values(user_id=user_id, idempotency_key=key, **wanted)
    # One statement, so simultaneous repeats cannot both insert. The update changes
    # nothing: it is there because DO NOTHING would not return the existing row.
    practice = db.scalars(
        new.on_conflict_do_update(
            index_elements=["user_id", "idempotency_key"],
            set_={"idempotency_key": new.excluded.idempotency_key},
        ).returning(PracticeSession)
    ).one()
    if any(getattr(practice, name) != value for name, value in wanted.items()):
        raise ApiError(
            422, "IDEMPOTENCY_KEY_REUSED", "This key was already used for a different session."
        )
    db.commit()
    return practice


def get_session(
    db: Session, user_id: uuid.UUID, session_id: uuid.UUID, *, lock: bool = False
) -> PracticeSession:
    query = select(PracticeSession).where(
        PracticeSession.id == session_id, PracticeSession.user_id == user_id
    )
    practice = db.scalar(query.with_for_update() if lock else query)
    if practice is None:
        raise _session_not_found()
    return practice


def encode_cursor(practice: PracticeSession) -> str:
    return base64.urlsafe_b64encode(
        f"{practice.created_at.isoformat()}|{practice.id}".encode()
    ).decode()


def decode_cursor(cursor: str) -> tuple[datetime, uuid.UUID]:
    try:
        created_at, session_id = base64.urlsafe_b64decode(cursor).decode().split("|")
        moment = datetime.fromisoformat(created_at)
        if moment.tzinfo is None:
            raise ValueError("cursor time has no zone")
        return moment, uuid.UUID(session_id)
    except (ValueError, binascii.Error) as exc:
        raise ApiError(422, "INVALID_CURSOR", "The page cursor is not valid.") from exc


def list_sessions(
    db: Session, user_id: uuid.UUID, limit: int, cursor: str | None
) -> tuple[list[tuple[PracticeSession, int, int]], str | None]:
    """Newest first. A cursor marks a place, so new sessions do not shift later pages.

    Each row comes with its number of attempts and of kept videos.
    """
    attempts = (
        select(func.count())
        .where(Attempt.session_id == PracticeSession.id, Attempt.status != "discarded")
        .scalar_subquery()
    )
    videos = (
        select(func.count())
        .select_from(MediaAsset)
        .join(Attempt, Attempt.id == MediaAsset.attempt_id)
        .where(Attempt.session_id == PracticeSession.id, MediaAsset.state == "ready")
        .scalar_subquery()
    )
    query = select(PracticeSession, attempts, videos).where(PracticeSession.user_id == user_id)
    if cursor is not None:
        query = query.where(
            tuple_(PracticeSession.created_at, PracticeSession.id) < decode_cursor(cursor)
        )
    query = query.order_by(PracticeSession.created_at.desc(), PracticeSession.id.desc())
    # One extra row tells us if more exist.
    rows = [(s, a, v) for s, a, v in db.execute(query.limit(limit + 1))]
    page = rows[:limit]
    return page, encode_cursor(page[-1][0]) if len(rows) > limit else None


def end_session(
    db: Session, user_id: uuid.UUID, session_id: uuid.UUID, data: SessionUpdate
) -> PracticeSession:
    practice = get_session(db, user_id, session_id, lock=True)
    if practice.status == data.status:
        return practice  # a repeated request is harmless
    if practice.status in ENDED:
        raise ApiError(409, "SESSION_ENDED", "This session has already ended.")
    if _attempt_in_progress(db, session_id):
        raise ApiError(409, "ATTEMPT_IN_PROGRESS", "Finish or discard the current attempt first.")
    practice.status = data.status
    practice.ended_at = datetime.now(UTC)
    db.commit()
    return practice


def delete_session(
    db: Session, storage: LocalStorage | None, user_id: uuid.UUID, session_id: uuid.UUID
) -> None:
    practice = get_session(db, user_id, session_id, lock=True)
    delete_files(db, storage, PracticeSession.id == session_id)
    db.delete(practice)
    db.commit()


def _attempt_in_progress(db: Session, session_id: uuid.UUID) -> bool:
    query = select(Attempt.id).where(
        Attempt.session_id == session_id, Attempt.status == "in_progress"
    )
    return db.scalar(query) is not None


def list_attempts(
    db: Session, user_id: uuid.UUID, session_id: uuid.UUID
) -> list[tuple[Attempt, MediaAsset | None, AnalysisRun | None]]:
    """Each attempt with its kept video and saved result, if it has them."""
    get_session(db, user_id, session_id)
    query = (
        select(Attempt, MediaAsset, AnalysisRun)
        .outerjoin(
            MediaAsset, (MediaAsset.attempt_id == Attempt.id) & (MediaAsset.state == "ready")
        )
        .outerjoin(AnalysisRun, AnalysisRun.attempt_id == Attempt.id)
        .where(Attempt.session_id == session_id)
        .order_by(Attempt.ordinal)
        .options(selectinload(AnalysisRun.repetitions))  # one query for all of them
    )
    return [(attempt, video, run) for attempt, video, run in db.execute(query)]


def start_attempt(
    db: Session, user_id: uuid.UUID, session_id: uuid.UUID, data: AttemptCreate
) -> Attempt:
    practice = get_session(db, user_id, session_id, lock=True)
    if practice.status in ENDED:
        raise ApiError(409, "SESSION_ENDED", "This session has already ended.")
    if _attempt_in_progress(db, session_id):
        raise ApiError(409, "ATTEMPT_IN_PROGRESS", "Finish or discard the current attempt first.")
    last = db.scalar(select(func.max(Attempt.ordinal)).where(Attempt.session_id == session_id))
    attempt = Attempt(session_id=session_id, ordinal=(last or 0) + 1, **data.model_dump())
    db.add(attempt)
    if practice.status == "created":
        practice.status = "active"
        practice.started_at = datetime.now(UTC)
    db.commit()
    return attempt


def end_attempt(
    db: Session, user_id: uuid.UUID, attempt_id: uuid.UUID, data: AttemptUpdate
) -> Attempt:
    # Lock the owning session, then read the attempt, so its status is current.
    owned = db.scalar(
        select(PracticeSession.id)
        .join(Attempt, Attempt.session_id == PracticeSession.id)
        .where(Attempt.id == attempt_id, PracticeSession.user_id == user_id)
        .with_for_update(of=PracticeSession)
    )
    attempt = db.get(Attempt, attempt_id) if owned else None
    if attempt is None:
        raise ApiError(404, "ATTEMPT_NOT_FOUND", "No attempt has this ID.")
    if attempt.status == data.status:
        return attempt
    if attempt.status != "in_progress":
        raise ApiError(409, "ATTEMPT_ENDED", "This attempt has already ended.")
    attempt.status = data.status
    attempt.ended_at = datetime.now(UTC)
    db.commit()
    return attempt
