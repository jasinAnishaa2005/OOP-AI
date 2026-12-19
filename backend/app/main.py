from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import (
    admin_exams,
    admin_topics,
    admin_users,
    auth,
    exams,
    health,
    progress,
    results,
    sittings,
    topics,
)
from app.config import get_settings
from app.core.observability import RequestContextMiddleware, configure_logging
from app.services.generation_worker import GenerationRecovery


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    # With dedicated workers, recovery runs there and the API process never generates.
    in_api = settings.generation_execution == "api" and settings.generation_recovery_enabled
    recovery = GenerationRecovery() if in_api else None
    if recovery:
        recovery.start()
    yield
    if recovery:
        recovery.stop()


def create_app() -> FastAPI:
    settings = get_settings()
    configure_logging(settings.log_level, settings.log_format)
    docs = settings.docs_enabled
    app = FastAPI(
        title=f"{settings.app_name} API",
        version="0.1.0",
        docs_url=f"{settings.api_prefix}/docs" if docs else None,
        redoc_url=None,
        openapi_url=f"{settings.api_prefix}/openapi.json" if docs else None,
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type", "Idempotency-Key", "X-Request-ID"],
        expose_headers=["X-Request-ID"],
    )
    # Outermost, so CORS responses and errors also get the request ID and security headers.
    app.add_middleware(
        RequestContextMiddleware,
        hsts=settings.environment == "production",
        docs_prefixes=(f"{settings.api_prefix}/docs",) if docs else (),
    )
    app.include_router(health.router, prefix=settings.api_prefix)
    app.include_router(auth.router, prefix=settings.api_prefix)
    app.include_router(topics.router, prefix=settings.api_prefix)
    app.include_router(admin_topics.router, prefix=settings.api_prefix)
    app.include_router(exams.router, prefix=settings.api_prefix)
    app.include_router(sittings.router, prefix=settings.api_prefix)
    app.include_router(results.router, prefix=settings.api_prefix)
    app.include_router(admin_exams.router, prefix=settings.api_prefix)
    app.include_router(progress.router, prefix=settings.api_prefix)
    app.include_router(admin_users.router, prefix=settings.api_prefix)
    return app


app = create_app()
