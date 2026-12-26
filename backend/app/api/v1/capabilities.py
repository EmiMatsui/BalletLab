from fastapi import APIRouter, Request

from app.core.config import Settings
from app.schemas.capabilities import (
    AnalysisCapabilities,
    Capabilities,
    CoachCapabilities,
    PracticeMode,
    VideoCapabilities,
)

router = APIRouter(tags=["capabilities"])


@router.get("/capabilities")
def get_capabilities(request: Request) -> Capabilities:
    """What this deployment can do now. A flag turns true only when the feature works."""
    settings: Settings = request.app.state.settings
    return Capabilities(
        profile=settings.profile,
        analysis=AnalysisCapabilities(browser=True, server=False),
        video=VideoCapabilities(
            storage=settings.asset_dir is not None,
            max_bytes=settings.max_video_bytes,
            max_seconds=settings.max_video_seconds,
        ),
        coach=CoachCapabilities(explanations=settings.gemini_api_key is not None),
        practice_modes=[
            PracticeMode(id="technique_lab", name="Technique Lab", available=True),
            PracticeMode(id="performance_review", name="Performance Review", available=True),
            PracticeMode(id="reference_comparison", name="Reference Comparison", available=True),
            PracticeMode(id="progress_review", name="Progress Review", available=True),
        ],
    )
