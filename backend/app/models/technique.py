import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Technique(Base):
    __tablename__ = "techniques"
    __table_args__ = (
        UniqueConstraint("slug"),
        CheckConstraint("status IN ('planned', 'experimental', 'validated')", name="status"),
        # A technique cannot be offered for analysis without a versioned config.
        CheckConstraint("status = 'planned' OR config_version IS NOT NULL", name="config_required"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, server_default=func.gen_random_uuid())
    slug: Mapped[str] = mapped_column(String(64))
    name: Mapped[str] = mapped_column(String(100))
    config_version: Mapped[str | None] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(16))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
