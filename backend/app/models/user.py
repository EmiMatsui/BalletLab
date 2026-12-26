import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    String,
    UniqueConstraint,
    false,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class User(Base):
    """An account. Email and name stay with the identity provider."""

    __tablename__ = "users"
    __table_args__ = (UniqueConstraint("auth_issuer", "auth_provider_subject"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, server_default=func.gen_random_uuid())
    auth_issuer: Mapped[str] = mapped_column(String(255))
    auth_provider_subject: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class AccountDeletion(Base):
    """Proof that an account was deleted, kept for a short time.

    A sign-in token stays valid until it expires. Without this, a page left open
    in another tab would quietly create the account again.
    """

    __tablename__ = "account_deletions"

    # A SHA-256 of who the account belonged to, so the row does not name them.
    identity_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    deleted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class DancerProfile(Base):
    __tablename__ = "dancer_profiles"
    __table_args__ = (
        CheckConstraint(
            "experience_level IN ('beginner', 'intermediate', 'advanced')", name="experience_level"
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    experience_level: Mapped[str | None] = mapped_column(String(16))
    goals: Mapped[list[str]] = mapped_column(ARRAY(String(200)), server_default=text("'{}'"))
    spoken_cues: Mapped[bool] = mapped_column(server_default=false())
    # Two separate consents. Both are off until the dancer turns them on.
    keep_raw_video: Mapped[bool] = mapped_column(server_default=false())
    keep_derived_data: Mapped[bool] = mapped_column(server_default=false())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
