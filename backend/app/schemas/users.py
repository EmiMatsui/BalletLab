import uuid
from datetime import datetime
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

ExperienceLevel = Literal["beginner", "intermediate", "advanced"]
Goal = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    created_at: datetime


class ProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    experience_level: ExperienceLevel | None
    goals: list[str]
    spoken_cues: bool
    keep_raw_video: bool
    keep_derived_data: bool
    updated_at: datetime


class ProfileUpdate(BaseModel):
    """Only the fields that are sent change. Only experience_level can be cleared with null."""

    model_config = ConfigDict(extra="forbid")

    experience_level: ExperienceLevel | None = None
    goals: list[Goal] | None = Field(default=None, max_length=10)
    spoken_cues: bool | None = None
    keep_raw_video: bool | None = None
    keep_derived_data: bool | None = None

    @model_validator(mode="after")
    def reject_nulls(self) -> Self:
        for name in self.model_fields_set - {"experience_level"}:
            if getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null")
        return self
