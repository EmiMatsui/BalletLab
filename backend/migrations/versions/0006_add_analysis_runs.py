"""Add saved plié measurements

Revision ID: 0006
Revises: 0005
"""

import sqlalchemy as sa
from alembic import op

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.create_table(
        "analysis_runs",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("attempt_id", sa.Uuid(), nullable=False),
        sa.Column("execution_mode", sa.String(length=16), nullable=False),
        sa.Column("engine_version", sa.String(length=32), nullable=False),
        sa.Column("model_version", sa.String(length=64), nullable=False),
        sa.Column("legs", sa.String(length=8), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "execution_mode IN ('browser')", name=op.f("ck_analysis_runs_execution_mode")
        ),
        sa.CheckConstraint("legs IN ('both', 'left', 'right')", name=op.f("ck_analysis_runs_legs")),
        sa.ForeignKeyConstraint(
            ["attempt_id"],
            ["attempts.id"],
            name=op.f("fk_analysis_runs_attempt_id_attempts"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_analysis_runs")),
        sa.UniqueConstraint("attempt_id", name=op.f("uq_analysis_runs_attempt_id")),
    )
    op.create_table(
        "repetitions",
        sa.Column("analysis_run_id", sa.Uuid(), nullable=False),
        sa.Column("ordinal", sa.Integer(), autoincrement=False, nullable=False),
        sa.Column("start_ms", sa.Integer(), nullable=False),
        sa.Column("bottom_start_ms", sa.Integer(), nullable=False),
        sa.Column("bottom_end_ms", sa.Integer(), nullable=False),
        sa.Column("end_ms", sa.Integer(), nullable=False),
        sa.Column("max_bend_deg", sa.Float(), nullable=False),
        sa.CheckConstraint("ordinal > 0", name=op.f("ck_repetitions_ordinal")),
        sa.CheckConstraint(
            "0 <= start_ms AND start_ms <= bottom_start_ms AND bottom_start_ms <= bottom_end_ms"
            " AND bottom_end_ms <= end_ms AND start_ms < end_ms",
            name=op.f("ck_repetitions_times_in_order"),
        ),
        sa.CheckConstraint(
            "max_bend_deg > 0 AND max_bend_deg <= 180", name=op.f("ck_repetitions_max_bend_deg")
        ),
        sa.ForeignKeyConstraint(
            ["analysis_run_id"],
            ["analysis_runs.id"],
            name=op.f("fk_repetitions_analysis_run_id_analysis_runs"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("analysis_run_id", "ordinal", name=op.f("pk_repetitions")),
    )


def downgrade() -> None:
    op.drop_table("repetitions")
    op.drop_table("analysis_runs")
