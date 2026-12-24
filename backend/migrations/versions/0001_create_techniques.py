"""Create the technique catalog and register Plié

Revision ID: 0001
Revises:
"""

import sqlalchemy as sa
from alembic import op

revision: str = "0001"
down_revision: str | None = None
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    techniques = op.create_table(
        "techniques",
        sa.Column("id", sa.Uuid(), server_default=sa.func.gen_random_uuid(), nullable=False),
        sa.Column("slug", sa.String(64), nullable=False),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("config_version", sa.String(32), nullable=True),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_techniques")),
        sa.UniqueConstraint("slug", name=op.f("uq_techniques_slug")),
        sa.CheckConstraint(
            "status IN ('planned', 'experimental', 'validated')",
            name=op.f("ck_techniques_status"),
        ),
        sa.CheckConstraint(
            "status = 'planned' OR config_version IS NOT NULL",
            name=op.f("ck_techniques_config_required"),
        ),
    )
    # 'planned' because no Plié analysis exists yet (it arrives in v0.3).
    op.bulk_insert(techniques, [{"slug": "plie", "name": "Plié", "status": "planned"}])


def downgrade() -> None:
    op.drop_table("techniques")
