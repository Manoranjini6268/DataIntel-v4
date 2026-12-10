"""Compile, cache, store and index a datasource's manifest.

Looked up in three tiers, as in cdmp-python-engine: process memory, then the
`manifest` row in LanceDB, then compilation from a live reflection. A cached or
stored manifest is used only while it was compiled from the datasource's current
settings (its row version) and is younger than ENGINE_MANIFEST_TTL_SECONDS.
Compiling re-indexes the datasource's vectors.
"""

from __future__ import annotations

import json
import logging
import threading
import time

from src.common.exception.errors import CompilationError, EngineError
from src.database import vectors
from src.modules.manifest.entities.manifest_entity import Manifest
from src.modules.query.es_dialect import DIALECT_NAME as ES_DIALECT
from src.modules.sources import source_service
from src.core.conf import settings
from src.utils import embeddings

log = logging.getLogger("dataintel.engine.manifest")

_memory: dict[tuple[int, int], Manifest] = {}
_locks: dict[tuple[int, int], threading.Lock] = {}
_locks_guard = threading.Lock()


def _lock_for(key: tuple[int, int]) -> threading.Lock:
    with _locks_guard:
        return _locks.setdefault(key, threading.Lock())


def _fresh(compiled_at: float) -> bool:
    ttl = settings.manifest_ttl_seconds()
    return ttl > 0 and time.time() - compiled_at < ttl


def get_manifest(tenant_id: int, source_id: int, refresh: bool = False) -> Manifest:
    config = source_service.resolve(tenant_id, source_id)
    key = (tenant_id, source_id)
    with _lock_for(key):
        if not refresh:
            cached = _memory.get(key)
            if cached and cached.version == config.version and _fresh(cached.compiledAt):
                return cached
            try:
                stored = vectors.stored_manifest(tenant_id, source_id)
            except Exception as err:  # noqa: BLE001 - an unreadable index means compiling, not failing
                log.warning("could not read the stored manifest for %s: %s", key, err)
                stored = None
            if stored and stored[1] == config.version and _fresh(stored[2]):
                manifest = Manifest.model_validate(stored[0])
                _memory[key] = manifest
                return manifest
        manifest = _compile(config)
        _memory[key] = manifest
        _index(manifest)
        return manifest


def _compile(config) -> Manifest:  # noqa: ANN001
    started = time.monotonic()
    try:
        reflected = source_service.reflect(config)
    except EngineError:
        raise
    except Exception as err:  # noqa: BLE001
        raise CompilationError("REFLECTION_FAILED", f"the datasource could not be reflected: {err}") from err

    references = {(r["fromModel"], r["fromColumn"]): f"{r['toModel']}.{r['toColumn']}" for r in reflected["relationships"]}
    for model in reflected["models"]:
        for column in model["columns"]:
            column["references"] = references.get((model["name"], column["name"]))

    manifest = Manifest(
        sourceId=config.source_id,
        tenantId=config.tenant_id,
        type=config.type,
        database=config.database or "",
        dialect="mysql" if config.type == "MYSQL" else ES_DIALECT,
        models=reflected["models"],
        relationships=reflected["relationships"],
        version=config.version,
        compiledAt=time.time(),
    )
    log.info(
        "compiled datasource %s (tenant %s): %s models in %.0fms",
        config.source_id,
        config.tenant_id,
        len(manifest.models),
        (time.monotonic() - started) * 1000,
    )
    return manifest


def model_text(model) -> str:  # noqa: ANN001
    columns = ", ".join(c.name for c in model.columns)
    return f"{model.kind} {model.name}{' — ' + model.comment if model.comment else ''}: {columns}"


def column_text(model, column) -> str:  # noqa: ANN001
    parts = [f"{model.name}.{column.name} ({column.type})"]
    if column.comment:
        parts.append(column.comment)
    if column.references:
        parts.append(f"references {column.references}")
    if column.values:
        parts.append("values: " + ", ".join(column.values))
    return " ".join(parts)


def _index(manifest: Manifest) -> None:
    """Writes the manifest and one vector per model and column. Never fails the request."""
    rows: list[dict] = []
    for model in manifest.models:
        rows.append({"kind": "model", "model": model.name, "column": "", "text": model_text(model)})
        for column in model.columns:
            rows.append({"kind": "column", "model": model.name, "column": column.name, "text": column_text(model, column)})

    vectors_for = embeddings.embed([row["text"] for row in rows])
    embedded = vectors_for is not None
    zero = [0.0] * settings.embed_dim()
    base = {
        "tenant_id": manifest.tenantId,
        "source_id": manifest.sourceId,
        "payload": "",
        "version": manifest.version,
        "compiled_at": manifest.compiledAt,
    }
    records = [
        {
            **base,
            **row,
            "id": f"{manifest.tenantId}:{manifest.sourceId}:{row['kind']}:{row['model']}:{row['column']}",
            "embedded": embedded,
            "vector": vectors_for[i] if embedded else zero,
        }
        for i, row in enumerate(rows)
    ]
    records.append(
        {
            **base,
            "id": f"{manifest.tenantId}:{manifest.sourceId}:manifest",
            "kind": "manifest",
            "model": "",
            "column": "",
            "text": "",
            "payload": json.dumps(manifest.model_dump()),
            "embedded": False,
            "vector": zero,
        }
    )
    try:
        vectors.replace_source(manifest.tenantId, manifest.sourceId, records)
    except Exception as err:  # noqa: BLE001 - the manifest still serves from memory
        log.warning("could not index datasource %s: %s", manifest.sourceId, err)


def forget(tenant_id: int, source_id: int) -> dict:
    _memory.pop((tenant_id, source_id), None)
    vectors.delete_source(tenant_id, source_id)
    return {"forgotten": True}
