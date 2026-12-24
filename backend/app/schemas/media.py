import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.core.video import ContentType


class AssetCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content_type: ContentType
    size_bytes: int = Field(gt=0)


class AssetOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    attempt_id: uuid.UUID
    content_type: ContentType
    size_bytes: int
    state: Literal["pending", "ready"]
    duration_ms: int | None
    created_at: datetime


class AssetList(BaseModel):
    items: list[AssetOut]
