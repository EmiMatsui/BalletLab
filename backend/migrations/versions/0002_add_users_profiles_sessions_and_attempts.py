"""Add users profiles sessions and attempts

Revision ID: 0002
Revises: 0001
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("auth_issuer", sa.String(length=255), nullable=False),
        sa.Column("auth_provider_subject", sa.String(length=255), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_users")),
        sa.UniqueConstraint(
            "auth_issuer",
            "auth_provider_subject",
            name=op.f("uq_users_auth_issuer_auth_provider_subject"),
        ),
    )
    op.create_table(
        "dancer_profiles",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("experience_level", sa.String(length=16), nullable=True),
        sa.Column(
            "goals",
            postgresql.ARRAY(sa.String(length=200)),
            server_default=sa.text("'{}'"),
            nullable=False,
        ),
        sa.Column("spoken_cues", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("keep_raw_video", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column(
            "keep_derived_data", sa.Boolean(), server_default=sa.text("false"), nullable=False
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "experience_level IN ('beginner', 'intermediate', 'advanced')",
            name=op.f("ck_dancer_profiles_experience_level"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_dancer_profiles_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", name=op.f("pk_dancer_profiles")),
    )
    op.create_table(
        "practice_sessions",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("mode", sa.String(length=32), nullable=False),
        sa.Column("technique_id", sa.Uuid(), nullable=True),
        sa.Column("goal", sa.String(length=200), nullable=True),
        sa.Column("status", sa.String(length=16), server_default="created", nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "(status IN ('completed', 'cancelled')) = (ended_at IS NOT NULL)",
            name=op.f("ck_practice_sessions_ended_at"),
        ),
        sa.CheckConstraint(
            "mode <> 'technique_lab' OR technique_id IS NOT NULL",
            name=op.f("ck_practice_sessions_technique_required"),
        ),
        sa.CheckConstraint(
            "mode IN ('technique_lab', 'performance_review', 'reference_comparison',"
            " 'progress_review')",
            name=op.f("ck_practice_sessions_mode"),
        ),
        sa.CheckConstraint(
            "status IN ('created', 'active', 'completed', 'cancelled')",
            name=op.f("ck_practice_sessions_status"),
        ),
        sa.ForeignKeyConstraint(
            ["technique_id"],
            ["techniques.id"],
            name=op.f("fk_practice_sessions_technique_id_techniques"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_practice_sessions_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_practice_sessions")),
    )
    op.create_index(
        "ix_practice_sessions_newest",
        "practice_sessions",
        ["user_id", sa.literal_column("created_at DESC"), sa.literal_column("id DESC")],
        unique=False,
    )
    op.create_table(
        "attempts",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("session_id", sa.Uuid(), nullable=False),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.Column("input_source", sa.String(length=16), nullable=False),
        sa.Column("status", sa.String(length=16), server_default="in_progress", nullable=False),
        sa.Column(
            "started_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "(status = 'in_progress') = (ended_at IS NULL)", name=op.f("ck_attempts_ended_at")
        ),
        sa.CheckConstraint(
            "input_source IN ('camera', 'upload')", name=op.f("ck_attempts_input_source")
        ),
        sa.CheckConstraint(
            "status IN ('in_progress', 'completed', 'discarded')", name=op.f("ck_attempts_status")
        ),
        sa.CheckConstraint("ordinal > 0", name=op.f("ck_attempts_ordinal")),
        sa.ForeignKeyConstraint(
            ["session_id"],
            ["practice_sessions.id"],
            name=op.f("fk_attempts_session_id_practice_sessions"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_attempts")),
        sa.UniqueConstraint("session_id", "ordinal", name=op.f("uq_attempts_session_id_ordinal")),
    )
    op.create_index(
        "uq_attempts_one_in_progress",
        "attempts",
        ["session_id"],
        unique=True,
        postgresql_where=sa.text("status = 'in_progress'"),
    )


def downgrade() -> None:
    op.drop_index(
        "uq_attempts_one_in_progress",
        table_name="attempts",
        postgresql_where=sa.text("status = 'in_progress'"),
    )
    op.drop_table("attempts")
    op.drop_index("ix_practice_sessions_newest", table_name="practice_sessions")
    op.drop_table("practice_sessions")
    op.drop_table("dancer_profiles")
    op.drop_table("users")
