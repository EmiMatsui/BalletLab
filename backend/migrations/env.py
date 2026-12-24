"""Alembic entry point. The URL comes from BALLET_DATABASE_URL, never from a file."""

from alembic import context

from app.core.config import Settings
from app.core.db import build_engine
from app.models import Base

engine = build_engine(Settings())
with engine.connect() as connection:
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()
engine.dispose()
