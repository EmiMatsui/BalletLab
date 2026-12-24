"""Add media assets

Revision ID: 0003
Revises: 0002
"""

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.create_table(
        "media_assets",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("attempt_id", sa.Uuid(), nullable=False),
        sa.Column("storage_key", sa.String(length=32), nullable=False),
        sa.Column("content_type", sa.String(length=32), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("state", sa.String(length=16), server_default="pending", nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=True),
        sa.Column("duration_ms", sa.Integer(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "content_type IN ('video/mp4', 'video/quicktime', 'video/webm')",
            name=op.f("ck_media_assets_content_type"),
        ),
        sa.CheckConstraint(
            "state = 'pending' OR (sha256 IS NOT NULL AND duration_ms IS NOT NULL)",
            name=op.f("ck_media_assets_ready_is_checked"),
        ),
        sa.CheckConstraint("state IN ('pending', 'ready')", name=op.f("ck_media_assets_state")),
        sa.CheckConstraint("size_bytes > 0", name=op.f("ck_media_assets_size_bytes")),
        sa.ForeignKeyConstraint(
            ["attempt_id"],
            ["attempts.id"],
            name=op.f("fk_media_assets_attempt_id_attempts"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_media_assets")),
        sa.UniqueConstraint("attempt_id", name=op.f("uq_media_assets_attempt_id")),
        sa.UniqueConstraint("storage_key", name=op.f("uq_media_assets_storage_key")),
    )


def downgrade() -> None:
    op.drop_table("media_assets")
