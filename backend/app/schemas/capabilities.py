from typing import Literal

from pydantic import BaseModel

from app.core.config import DeploymentProfile


class AnalysisCapabilities(BaseModel):
    browser: bool
    server: bool


class VideoCapabilities(BaseModel):
    storage: bool
    max_bytes: int
    max_seconds: int


class CoachCapabilities(BaseModel):
    explanations: bool
    """Whether Gemini can put results into words. Everything else works without it."""


class PracticeMode(BaseModel):
    id: Literal["technique_lab", "performance_review", "reference_comparison", "progress_review"]
    name: str
    available: bool


class Capabilities(BaseModel):
    profile: DeploymentProfile
    analysis: AnalysisCapabilities
    video: VideoCapabilities
    coach: CoachCapabilities
    practice_modes: list[PracticeMode]
