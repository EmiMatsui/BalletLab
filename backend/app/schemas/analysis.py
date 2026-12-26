import uuid
from datetime import datetime
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

# A video lasts minutes at most, so this only stops nonsense. It fits the column.
Milliseconds = Annotated[int, Field(ge=0, le=86_400_000)]
Version = Annotated[str, Field(min_length=1, pattern=r"^[A-Za-z0-9._-]+$")]


class RepetitionData(BaseModel):
    """One plié. Times are from the start of the video, and 0 degrees is a straight leg."""

    model_config = ConfigDict(extra="forbid", from_attributes=True)

    start_ms: Milliseconds
    bottom_start_ms: Milliseconds
    bottom_end_ms: Milliseconds
    end_ms: Milliseconds
    max_bend_deg: float = Field(gt=0, le=180, allow_inf_nan=False)

    @model_validator(mode="after")
    def times_in_order(self) -> Self:
        if not self.start_ms <= self.bottom_start_ms <= self.bottom_end_ms <= self.end_ms:
            raise ValueError("the times must be in order")
        if self.start_ms == self.end_ms:
            raise ValueError("a repetition must take time")
        return self


class AnalysisCreate(BaseModel):
    """Measurements only. Unknown fields are refused, so body positions cannot be sent."""

    model_config = ConfigDict(extra="forbid")

    engine_version: Annotated[Version, Field(max_length=32)]
    model_version: Annotated[Version, Field(max_length=64)]
    legs: Literal["both", "left", "right"]
    # Empty means that pliés were looked for and none were found.
    repetitions: list[RepetitionData] = Field(max_length=500)

    @model_validator(mode="after")
    def one_after_the_other(self) -> Self:
        for before, after in zip(self.repetitions, self.repetitions[1:], strict=False):
            if after.start_ms < before.end_ms:
                raise ValueError("the repetitions must follow each other")
        return self


class AnalysisOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    attempt_id: uuid.UUID
    execution_mode: Literal["browser"]
    engine_version: str
    model_version: str
    legs: Literal["both", "left", "right"]
    repetitions: list[RepetitionData]
    created_at: datetime


class ProgressItem(BaseModel):
    """One saved result, with where it can be found again."""

    session_id: uuid.UUID
    attempt_ordinal: int
    practiced_at: datetime
    goal: str | None
    analysis: AnalysisOut


class Progress(BaseModel):
    """Newest first. Older results than these are left out."""

    items: list[ProgressItem]
