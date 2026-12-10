"""OpenAI embeddings over urllib, as cdmp-python-engine's embedder does.

Returns None when no key is configured or the call fails: every caller then
degrades to lexical scoring and reports that it did.
"""

from __future__ import annotations

import json
import logging
import urllib.error
import urllib.request

from src.core.conf import settings

log = logging.getLogger("dataintel.engine.embeddings")


def available() -> bool:
    return bool(settings.openai_api_key())


def embed(texts: list[str]) -> list[list[float]] | None:
    if not texts:
        return []
    if not available():
        return None
    vectors: list[list[float]] = []
    batch = settings.embed_batch()
    for start in range(0, len(texts), batch):
        chunk = [t[:8000] or " " for t in texts[start : start + batch]]
        req = urllib.request.Request(
            f"{settings.openai_base_url()}/embeddings",
            data=json.dumps({"model": settings.embed_model(), "input": chunk}).encode(),
            method="POST",
        )
        req.add_header("Content-Type", "application/json")
        req.add_header("Authorization", f"Bearer {settings.openai_api_key()}")
        try:
            with urllib.request.urlopen(req, timeout=settings.embed_timeout_seconds()) as response:  # noqa: S310
                payload = json.loads(response.read())
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as err:
            log.warning("embedding request failed, degrading to lexical retrieval: %s", err)
            return None
        data = sorted(payload.get("data", []), key=lambda item: item.get("index", 0))
        for item in data:
            vector = item.get("embedding") or []
            if len(vector) != settings.embed_dim():
                log.warning(
                    "embedding width %s does not match DATAINTEL_ENGINE_EMBED_DIM=%s; degrading",
                    len(vector),
                    settings.embed_dim(),
                )
                return None
            vectors.append(vector)
    return vectors
