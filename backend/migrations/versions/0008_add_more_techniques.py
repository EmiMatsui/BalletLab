"""More movements can be measured, but have not been validated on real dancers

Revision ID: 0008
Revises: 0007
"""

from alembic import op
from sqlalchemy import text

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | None = None
depends_on: str | None = None

SLUGS = {
    "releve": "Relevé",
    "tendu": "Tendu",
    "retire": "Retiré",
    "battement": "Grand battement",
}


def upgrade() -> None:
    # They exist already if this was undone before.
    statement = text(
        "INSERT INTO techniques (slug, name, status, config_version)"
        " VALUES (:slug, :name, 'experimental', '1') ON CONFLICT (slug)"
        " DO UPDATE SET status = excluded.status, config_version = excluded.config_version"
    )
    for slug, name in SLUGS.items():
        op.get_bind().execute(statement, {"slug": slug, "name": name})


def downgrade() -> None:
    # Practice sessions can belong to these, so they stay in the list, as not built yet.
    statement = text(
        "UPDATE techniques SET status = 'planned', config_version = NULL WHERE slug = :slug"
    )
    for slug in SLUGS:
        op.get_bind().execute(statement, {"slug": slug})
