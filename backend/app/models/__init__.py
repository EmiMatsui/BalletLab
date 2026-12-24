"""Importing this package registers every table on Base.metadata."""

from app.models.base import Base
from app.models.media import MediaAsset
from app.models.practice import Attempt, PracticeSession
from app.models.technique import Technique
from app.models.user import DancerProfile, User

__all__ = [
    "Attempt",
    "Base",
    "DancerProfile",
    "MediaAsset",
    "PracticeSession",
    "Technique",
    "User",
]
