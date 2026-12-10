"""The shared-secret guard every `/v1` route runs behind, as in cdmp-python-engine.

Raises rather than returning an envelope: an unauthenticated request is not something
a model can recover from by asking differently. `/healthz` is the exception.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends, Header, HTTPException

from src.core.conf import settings


async def verify_engine_key(
    x_engine_key: Annotated[str | None, Header(description="Shared secret the DataIntel API presents")] = None,
) -> None:
    expected = settings.api_key()
    if expected and (x_engine_key or "") != expected:
        raise HTTPException(status_code=401, detail="invalid or missing X-Engine-Key")


DependsEngineKey = Depends(verify_engine_key)
