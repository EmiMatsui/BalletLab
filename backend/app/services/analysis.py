"""Rules for saving what was measured.

The browser does the measuring, so the server cannot check that the numbers are
right. It checks that they are possible, that the dancer agreed to save them, and
which version of the calculations they came from.
"""

import uuid

from sqlalchemy import delete, select
from sqlalchemy.orm import Session, selectinload

from app.core.errors import ApiError
from app.models import AnalysisRun, Attempt, DancerProfile, PracticeSession, Repetition, Technique
from app.schemas.analysis import AnalysisCreate, AnalysisOut, ProgressItem
from app.services.media import owned_attempt

# Enough to see a trend, and small enough to send at once.
PROGRESS_LIMIT = 100


def save_browser_result(
    db: Session, user_id: uuid.UUID, attempt_id: uuid.UUID, data: AnalysisCreate
) -> AnalysisRun:
    """Save a result, or return the one already saved if it is the same."""
    # Locks the session, so repeated requests run one after the other.
    attempt = owned_attempt(db, user_id, attempt_id, lock=True)
    if not db.get_one(DancerProfile, user_id, populate_existing=True).keep_derived_data:
        raise ApiError(
            403, "CONSENT_REQUIRED", "Turn on saving measurements before sending a result."
        )
    if attempt.status != "completed":
        raise ApiError(409, "ATTEMPT_NOT_COMPLETED", "Finish the attempt before saving a result.")
    technique = db.scalar(
        select(Technique)
        .join(PracticeSession, PracticeSession.technique_id == Technique.id)
        .where(PracticeSession.id == attempt.session_id)
    )
    if technique is None or technique.slug != "plie":
        raise ApiError(409, "NOT_MEASURABLE", "Only plié practice can be measured.")
    if data.engine_version != technique.config_version:
        raise ApiError(
            409, "ENGINE_VERSION_MISMATCH", "Ballet Lab was updated. Reload the page and try again."
        )

    existing = db.scalar(select(AnalysisRun).where(AnalysisRun.attempt_id == attempt_id))
    if existing is not None:
        saved = AnalysisOut.model_validate(existing).model_dump(include=set(data.model_dump()))
        if saved != data.model_dump():
            raise ApiError(409, "RESULT_EXISTS", "This attempt already has a different result.")
        return existing

    run = AnalysisRun(
        attempt_id=attempt_id,
        execution_mode="browser",
        **data.model_dump(exclude={"repetitions"}),
        repetitions=[
            Repetition(ordinal=i, **repetition.model_dump())
            for i, repetition in enumerate(data.repetitions, start=1)
        ],
    )
    db.add(run)
    db.commit()
    return run


def delete_run(db: Session, user_id: uuid.UUID, run_id: uuid.UUID) -> None:
    run = db.scalar(
        select(AnalysisRun)
        .join(Attempt, Attempt.id == AnalysisRun.attempt_id)
        .join(PracticeSession, PracticeSession.id == Attempt.session_id)
        .where(AnalysisRun.id == run_id, PracticeSession.user_id == user_id)
        .with_for_update(of=(PracticeSession, AnalysisRun))
    )
    if run is None:
        raise ApiError(404, "ANALYSIS_NOT_FOUND", "No analysis has this ID.")
    db.delete(run)
    db.commit()


def delete_all_runs(db: Session, user_id: uuid.UUID) -> None:
    """Forget every measurement. Recommendations are worked out from them, so those go too."""
    # A result being saved holds its session's lock, so wait for it. Otherwise it
    # would appear just after the dancer was told that everything is deleted.
    db.execute(
        select(PracticeSession.id)
        .where(PracticeSession.user_id == user_id)
        .order_by(PracticeSession.id)
        .with_for_update()
    )
    mine = (
        select(Attempt.id)
        .join(PracticeSession, PracticeSession.id == Attempt.session_id)
        .where(PracticeSession.user_id == user_id)
    )
    db.execute(delete(AnalysisRun).where(AnalysisRun.attempt_id.in_(mine)))
    db.commit()


def list_progress(db: Session, user_id: uuid.UUID) -> list[ProgressItem]:
    rows = db.execute(
        select(AnalysisRun, Attempt, PracticeSession.goal)
        .join(Attempt, Attempt.id == AnalysisRun.attempt_id)
        .join(PracticeSession, PracticeSession.id == Attempt.session_id)
        .where(PracticeSession.user_id == user_id)
        .order_by(Attempt.started_at.desc(), Attempt.id)
        .limit(PROGRESS_LIMIT)
        .options(selectinload(AnalysisRun.repetitions))
    )
    return [
        ProgressItem(
            session_id=attempt.session_id,
            attempt_ordinal=attempt.ordinal,
            practiced_at=attempt.started_at,
            goal=goal,
            analysis=AnalysisOut.model_validate(run),
        )
        for run, attempt, goal in rows
    ]
