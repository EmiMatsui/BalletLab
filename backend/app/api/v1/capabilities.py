from fastapi import APIRouter, Request

from app.core.config import Settings
from app.schemas.capabilities import (
    AnalysisCapabilities,
    Capabilities,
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
        analysis=AnalysisCapabilities(browser=False, server=False),
        video=VideoCapabilities(
            storage=settings.asset_dir is not None,
            max_bytes=settings.max_video_bytes,
            max_seconds=settings.max_video_seconds,
        ),
        practice_modes=[
            PracticeMode(id="technique_lab", name="Technique Lab", available=False),
            PracticeMode(id="performance_review", name="Performance Review", available=False),
            PracticeMode(id="reference_comparison", name="Reference Comparison", available=False),
            PracticeMode(id="progress_review", name="Progress Review", available=False),
        ],
    )
