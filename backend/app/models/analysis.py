import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class AnalysisRun(Base):
    """What was measured in one attempt, and with what. Never changed after it is saved.

    Its owner is the owner of the attempt's session.
    """

    __tablename__ = "analysis_runs"
    __table_args__ = (
        UniqueConstraint("attempt_id"),
        CheckConstraint("execution_mode IN ('browser')", name="execution_mode"),
        CheckConstraint("legs IN ('both', 'left', 'right')", name="legs"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, server_default=func.gen_random_uuid())
    attempt_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("attempts.id", ondelete="CASCADE"))
    execution_mode: Mapped[str] = mapped_column(String(16))
    # The version of the plié calculations, and of the model that found the body.
    # Only results where both are the same can be compared fairly.
    engine_version: Mapped[str] = mapped_column(String(32))
    model_version: Mapped[str] = mapped_column(String(64))
    legs: Mapped[str] = mapped_column(String(8))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    repetitions: Mapped[list["Repetition"]] = relationship(
        order_by="Repetition.ordinal", cascade="all, delete-orphan", passive_deletes=True
    )


class Repetition(Base):
    """One plié. Times are milliseconds from the start of the video."""

    __tablename__ = "repetitions"
    __table_args__ = (
        CheckConstraint("ordinal > 0", name="ordinal"),
        CheckConstraint(
            "0 <= start_ms AND start_ms <= bottom_start_ms AND bottom_start_ms <= bottom_end_ms"
            " AND bottom_end_ms <= end_ms AND start_ms < end_ms",
            name="times_in_order",
        ),
        # Written so that NaN, which PostgreSQL sorts above every number, is refused too.
        CheckConstraint("max_bend_deg > 0 AND max_bend_deg <= 180", name="max_bend_deg"),
    )

    analysis_run_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("analysis_runs.id", ondelete="CASCADE"), primary_key=True
    )
    ordinal: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    start_ms: Mapped[int]
    bottom_start_ms: Mapped[int]
    bottom_end_ms: Mapped[int]
    end_ms: Mapped[int]
    max_bend_deg: Mapped[float]
