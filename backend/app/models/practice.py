import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class PracticeSession(Base):
    __tablename__ = "practice_sessions"
    __table_args__ = (
        CheckConstraint(
            "mode IN ('technique_lab', 'performance_review', 'reference_comparison',"
            " 'progress_review')",
            name="mode",
        ),
        CheckConstraint("status IN ('created', 'active', 'completed', 'cancelled')", name="status"),
        CheckConstraint(
            "mode <> 'technique_lab' OR technique_id IS NOT NULL", name="technique_required"
        ),
        CheckConstraint(
            "(status IN ('completed', 'cancelled')) = (ended_at IS NOT NULL)", name="ended_at"
        ),
        # Per user, so nobody can discover or collide with another user's key.
        UniqueConstraint("user_id", "idempotency_key"),
        # Matches the one list query: a user's sessions, newest first.
        Index("ix_practice_sessions_newest", "user_id", text("created_at DESC"), text("id DESC")),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, server_default=func.gen_random_uuid())
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    mode: Mapped[str] = mapped_column(String(32))
    technique_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("techniques.id"))
    goal: Mapped[str | None] = mapped_column(String(200))
    # Chosen by the client, so a repeated request finds the session it already made.
    idempotency_key: Mapped[uuid.UUID | None]
    status: Mapped[str] = mapped_column(String(16), server_default="created")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Attempt(Base):
    """One recording within a session. Its owner is the session's owner."""

    __tablename__ = "attempts"
    __table_args__ = (
        UniqueConstraint("session_id", "ordinal"),
        CheckConstraint("ordinal > 0", name="ordinal"),
        CheckConstraint("input_source IN ('camera', 'upload')", name="input_source"),
        CheckConstraint("status IN ('in_progress', 'completed', 'discarded')", name="status"),
        CheckConstraint("(status = 'in_progress') = (ended_at IS NULL)", name="ended_at"),
        Index(
            "uq_attempts_one_in_progress",
            "session_id",
            unique=True,
            postgresql_where=text("status = 'in_progress'"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, server_default=func.gen_random_uuid())
    session_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("practice_sessions.id", ondelete="CASCADE")
    )
    ordinal: Mapped[int]
    input_source: Mapped[str] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(16), server_default="in_progress")
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
