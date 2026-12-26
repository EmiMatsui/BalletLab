"""Application factory. Run with: uvicorn --factory app.main:create_app"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from sqlalchemy.orm import sessionmaker

from app.api import health
from app.api.v1 import analysis, assets, attempts, capabilities, coach, sessions, techniques, users
from app.core.auth import TokenVerifier
from app.core.config import Settings
from app.core.db import build_engine
from app.core.errors import register_error_handlers
from app.core.gemini import GeminiClient
from app.core.observability import RequestContextMiddleware, configure_logging
from app.core.storage import LocalStorage
from app.services.coach import ExplanationLimit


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
    app.state.token_verifier = TokenVerifier(settings)
    app.state.session_factory = sessionmaker(engine)
    app.state.storage = LocalStorage(settings.asset_dir) if settings.asset_dir else None
    app.state.gemini = (
        GeminiClient(settings.gemini_api_key, settings.gemini_model)
        if settings.gemini_api_key
        else None
    )
    app.state.explanation_limit = ExplanationLimit()
    app.add_middleware(RequestContextMiddleware)
    register_error_handlers(app)
    app.include_router(health.router)
    app.include_router(capabilities.router, prefix="/api/v1")
    for module in (techniques, users, sessions, attempts, assets, analysis, coach):
        app.include_router(module.router, prefix="/api/v1")
    return app
