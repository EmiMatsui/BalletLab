import uuid
from typing import Literal

from pydantic import BaseModel, ConfigDict


class TechniqueOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    slug: str
    name: str
    config_version: str | None
    status: Literal["planned", "experimental", "validated"]


class TechniqueList(BaseModel):
    items: list[TechniqueOut]
