import uuid

from fastapi import APIRouter

from app.api.v1.sessions import CONFLICT
from app.core.auth import AUTH_ERRORS, CurrentUser
from app.core.db import SessionDep
from app.schemas.practice import AttemptOut, AttemptUpdate
from app.services import practice

router = APIRouter(prefix="/attempts", tags=["practice"], responses=AUTH_ERRORS)


@router.patch("/{attempt_id}", responses=CONFLICT)
def end_attempt(
    user: CurrentUser, db: SessionDep, attempt_id: uuid.UUID, data: AttemptUpdate
) -> AttemptOut:
    return AttemptOut.model_validate(practice.end_attempt(db, user.id, attempt_id, data))
