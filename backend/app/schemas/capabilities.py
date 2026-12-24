from typing import Literal

from pydantic import BaseModel

from app.core.config import DeploymentProfile


class AnalysisCapabilities(BaseModel):
    browser: bool
    server: bool


class PracticeMode(BaseModel):
    id: Literal["technique_lab", "performance_review", "reference_comparison", "progress_review"]
    name: str
    available: bool


class Capabilities(BaseModel):
    profile: DeploymentProfile
    analysis: AnalysisCapabilities
    practice_modes: list[PracticeMode]
