import uuid
from typing import Any

from fastapi import APIRouter

from app.api.v1.sessions import CONFLICT, NOT_FOUND
from app.core.auth import AUTH_ERRORS, CurrentUser
from app.core.db import SessionDep
from app.core.errors import ErrorResponse
from app.schemas.analysis import AnalysisCreate, AnalysisOut, Progress
from app.services import analysis

REFUSED: dict[int | str, dict[str, Any]] = {**CONFLICT, 403: {"model": ErrorResponse}}

router = APIRouter(tags=["analysis"], responses=AUTH_ERRORS)


@router.post("/attempts/{attempt_id}/analysis-runs", status_code=201, responses=REFUSED)
def save_browser_result(
    user: CurrentUser, db: SessionDep, attempt_id: uuid.UUID, data: AnalysisCreate
) -> AnalysisOut:
    """Save what the browser measured. Sending the same result again is safe."""
    return AnalysisOut.model_validate(analysis.save_browser_result(db, user.id, attempt_id, data))


@router.delete("/analysis-runs/{analysis_run_id}", status_code=204, responses=NOT_FOUND)
def delete_analysis_run(user: CurrentUser, db: SessionDep, analysis_run_id: uuid.UUID) -> None:
    analysis.delete_run(db, user.id, analysis_run_id)


@router.delete("/analysis-runs", status_code=204)
def delete_all_analysis_runs(user: CurrentUser, db: SessionDep) -> None:
    """Delete every saved measurement of the signed-in user."""
    analysis.delete_all_runs(db, user.id)


@router.get("/progress")
def get_progress(user: CurrentUser, db: SessionDep) -> Progress:
    return Progress(items=analysis.list_progress(db, user.id))
