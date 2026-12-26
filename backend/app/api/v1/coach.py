from typing import Any

from fastapi import APIRouter, Request

from app.core.auth import AUTH_ERRORS, CurrentUser
from app.core.db import SessionDep
from app.core.errors import ApiError, ErrorResponse
from app.core.gemini import GeminiClient
from app.schemas.coach import ExplanationOut, ExplanationRequest
from app.services import coach

FAILED: dict[int | str, dict[str, Any]] = {
    **AUTH_ERRORS,
    429: {"model": ErrorResponse},
    502: {"model": ErrorResponse},
}

router = APIRouter(prefix="/coach", tags=["coach"], responses=FAILED)


@router.post("/explanations")
def explain(
    request: Request, user: CurrentUser, db: SessionDep, data: ExplanationRequest
) -> ExplanationOut:
    """Ask Google's Gemini to explain measured facts in other words. Nothing is saved.

    Only the facts are sent: no video, body positions, name, account or goal.
    """
    gemini: GeminiClient | None = request.app.state.gemini
    if gemini is None:
        raise ApiError(503, "COACH_NOT_CONFIGURED", "Gemini is not set up on this server.")
    request.app.state.explanation_limit.take(str(user.id))
    db.close()  # Gemini can take a while, and others may need the connection
    return coach.explain(gemini, data.facts)
