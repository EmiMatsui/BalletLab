from fastapi import APIRouter, Request

from app.schemas.capabilities import AnalysisCapabilities, Capabilities, PracticeMode

router = APIRouter(tags=["capabilities"])


@router.get("/capabilities")
def get_capabilities(request: Request) -> Capabilities:
    """What this deployment can do now. A flag turns true only when the feature works."""
    return Capabilities(
        profile=request.app.state.settings.profile,
        analysis=AnalysisCapabilities(browser=False, server=False),
        practice_modes=[
            PracticeMode(id="technique_lab", name="Technique Lab", available=False),
            PracticeMode(id="performance_review", name="Performance Review", available=False),
            PracticeMode(id="reference_comparison", name="Reference Comparison", available=False),
            PracticeMode(id="progress_review", name="Progress Review", available=False),
        ],
    )
