import uuid
from datetime import datetime
from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, model_validator

from app.schemas.analysis import AnalysisOut
from app.schemas.media import AssetOut
from app.schemas.users import Goal

Mode = Literal["technique_lab", "performance_review", "reference_comparison", "progress_review"]


class SessionCreate(BaseModel):
    # Unknown fields are refused, so sending an owner ID is an error, not ignored.
    model_config = ConfigDict(extra="forbid")

    mode: Mode
    technique_id: uuid.UUID | None = None
    goal: Goal | None = None

    @model_validator(mode="after")
    def technique_lab_needs_a_technique(self) -> Self:
        if self.mode == "technique_lab" and self.technique_id is None:
            raise ValueError("technique_lab needs a technique_id")
        return self


class SessionUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["completed", "cancelled"]


class SessionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    mode: Mode
    technique_id: uuid.UUID | None
    goal: str | None
    status: Literal["created", "active", "completed", "cancelled"]
    created_at: datetime
    started_at: datetime | None
    ended_at: datetime | None


class SessionSummary(SessionOut):
    """Discarded attempts and unfinished uploads are not counted."""

    attempt_count: int
    video_count: int


class SessionPage(BaseModel):
    items: list[SessionSummary]
    next_cursor: str | None


class AttemptCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    input_source: Literal["camera", "upload"]


class AttemptUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["completed", "discarded"]


class AttemptOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    session_id: uuid.UUID
    ordinal: int
    input_source: Literal["camera", "upload"]
    status: Literal["in_progress", "completed", "discarded"]
    started_at: datetime
    ended_at: datetime | None


class AttemptDetail(AttemptOut):
    video: AssetOut | None
    analysis: AnalysisOut | None


class AttemptList(BaseModel):
    items: list[AttemptDetail]
