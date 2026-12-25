"""Plié can be measured, but has not been validated on real dancers

Revision ID: 0005
Revises: 0004
"""

from alembic import op

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.execute(
        "UPDATE techniques SET status = 'experimental', config_version = '1' WHERE slug = 'plie'"
    )


def downgrade() -> None:
    op.execute(
        "UPDATE techniques SET status = 'planned', config_version = NULL WHERE slug = 'plie'"
    )
