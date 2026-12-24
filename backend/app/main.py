"""Application factory. Run with: uvicorn --factory app.main:create_app"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from sqlalchemy.orm import sessionmaker

from app.api import health
from app.api.v1 import capabilities, techniques
from app.core.config import Settings
from app.core.db import build_engine
from app.core.errors import register_error_handlers
from app.core.observability import RequestContextMiddleware, configure_logging


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    configure_logging(settings.log_level)
    engine = build_engine(settings)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        yield
        engine.dispose()

    app = FastAPI(title="Ballet Lab API", version="0.1.0", lifespan=lifespan)
    app.state.settings = settings
    app.state.session_factory = sessionmaker(engine)
    app.add_middleware(RequestContextMiddleware)
    register_error_handlers(app)
    app.include_router(health.router)
    app.include_router(capabilities.router, prefix="/api/v1")
    app.include_router(techniques.router, prefix="/api/v1")
    return app
