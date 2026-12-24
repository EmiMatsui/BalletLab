import uuid
from typing import Any

from fastapi import APIRouter
from sqlalchemy import select

from app.core.db import SessionDep
from app.core.errors import ApiError, ErrorResponse
from app.models import Technique
from app.schemas.techniques import TechniqueList, TechniqueOut

UNAVAILABLE: dict[int | str, dict[str, Any]] = {503: {"model": ErrorResponse}}

router = APIRouter(prefix="/techniques", tags=["techniques"], responses=UNAVAILABLE)


@router.get("")
def list_techniques(session: SessionDep) -> TechniqueList:
    rows = session.scalars(select(Technique).order_by(Technique.name))
    return TechniqueList(items=[TechniqueOut.model_validate(row) for row in rows])


@router.get("/{technique_id}", responses={404: {"model": ErrorResponse}})
def get_technique(technique_id: uuid.UUID, session: SessionDep) -> TechniqueOut:
    technique = session.get(Technique, technique_id)
    if technique is None:
        raise ApiError(404, "TECHNIQUE_NOT_FOUND", "No technique has this ID.")
    return TechniqueOut.model_validate(technique)
