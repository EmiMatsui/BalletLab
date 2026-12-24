"""Importing this package registers every table on Base.metadata."""

from app.models.base import Base
from app.models.technique import Technique

__all__ = ["Base", "Technique"]
