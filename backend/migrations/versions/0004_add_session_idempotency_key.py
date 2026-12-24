"""Add an idempotency key to practice sessions

Revision ID: 0004
Revises: 0003
"""

import sqlalchemy as sa
from alembic import op

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    # Existing sessions keep NULL. PostgreSQL never treats two NULLs as equal.
    op.add_column("practice_sessions", sa.Column("idempotency_key", sa.Uuid(), nullable=True))
    op.create_unique_constraint(
        op.f("uq_practice_sessions_user_id_idempotency_key"),
        "practice_sessions",
        ["user_id", "idempotency_key"],
    )


def downgrade() -> None:
    op.drop_constraint(
        op.f("uq_practice_sessions_user_id_idempotency_key"), "practice_sessions", type_="unique"
    )
    op.drop_column("practice_sessions", "idempotency_key")
