"""Movements are measured with new rules, so old results cannot be compared with new ones

Revision ID: 0009
Revises: 0008
"""

from alembic import op

revision: str = "0009"
down_revision: str | None = "0008"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.execute("UPDATE techniques SET config_version = '2' WHERE config_version = '1'")


def downgrade() -> None:
    op.execute("UPDATE techniques SET config_version = '1' WHERE config_version = '2'")
