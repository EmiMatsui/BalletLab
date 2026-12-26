"""Importing this package registers every table on Base.metadata."""

from app.models.analysis import AnalysisRun, Repetition
from app.models.base import Base
from app.models.media import MediaAsset
from app.models.practice import Attempt, PracticeSession
from app.models.technique import Technique
from app.models.user import AccountDeletion, DancerProfile, User

__all__ = [
    "AccountDeletion",
    "AnalysisRun",
    "Attempt",
    "Base",
    "DancerProfile",
    "MediaAsset",
    "PracticeSession",
    "Repetition",
    "Technique",
    "User",
]
