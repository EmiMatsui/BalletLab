import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class MediaAsset(Base):
    """A kept video. Its owner is the owner of the attempt's session."""

    __tablename__ = "media_assets"
    __table_args__ = (
        UniqueConstraint("attempt_id"),
        UniqueConstraint("storage_key"),
        CheckConstraint(
            "content_type IN ('video/mp4', 'video/quicktime', 'video/webm')", name="content_type"
        ),
        CheckConstraint("size_bytes > 0", name="size_bytes"),
        CheckConstraint("state IN ('pending', 'ready')", name="state"),
        CheckConstraint(
            "state = 'pending' OR (sha256 IS NOT NULL AND duration_ms IS NOT NULL)",
            name="ready_is_checked",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, server_default=func.gen_random_uuid())
    attempt_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("attempts.id", ondelete="CASCADE"))
    storage_key: Mapped[str] = mapped_column(String(32))
    content_type: Mapped[str] = mapped_column(String(32))
    size_bytes: Mapped[int] = mapped_column(BigInteger)
    state: Mapped[str] = mapped_column(String(16), server_default="pending")
    sha256: Mapped[str | None] = mapped_column(String(64))
    duration_ms: Mapped[int | None]
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
