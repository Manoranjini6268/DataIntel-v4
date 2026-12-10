"""Application bootstrap: build the FastAPI instance and mount the modules."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from src import __version__
from src.app_module import AppModule
from src.common.security.crypto import key_problem
from src.core.conf import settings


def register_app() -> FastAPI:
    app = FastAPI(title="DataIntel Engine", version=__version__, lifespan=lifespan)
    app.include_router(AppModule.get_router())
    return app


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    # A key of the wrong length can never decrypt any password: refuse to start
    # rather than failing every MySQL datasource at runtime.
    problem = key_problem(settings.encryption_key())
    if problem is not None:
        raise RuntimeError(problem)
    yield
