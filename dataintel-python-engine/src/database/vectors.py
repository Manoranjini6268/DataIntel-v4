"""The semantic-model index in LanceDB — CDMP keeps the same index in Qdrant.

Embedded and file-based, so there is no server to run. One table, `semantic_models`,
holds per datasource:

* one row per model (table / index) and per column, with its vector, and
* one `manifest` row carrying the compiled manifest as JSON, so a restart does not
  re-reflect every datasource.

Every read filters on tenant_id AND source_id. A row whose vector could not be
computed (no OPENAI_API_KEY) is stored with `embedded = false` and a zero vector;
retrieval over such rows falls back to lexical scoring and says so.
"""

from __future__ import annotations

import json
import logging
import threading
from typing import Any

import pyarrow as pa

from src.core.conf import settings

log = logging.getLogger("dataintel.engine.vectors")
_lock = threading.Lock()
_db: Any = None


def _schema() -> pa.Schema:
    return pa.schema(
        [
            pa.field("id", pa.string()),
            pa.field("tenant_id", pa.int64()),
            pa.field("source_id", pa.int64()),
            pa.field("kind", pa.string()),  # manifest | model | column
            pa.field("model", pa.string()),
            pa.field("column", pa.string()),
            pa.field("text", pa.string()),
            pa.field("payload", pa.string()),
            pa.field("version", pa.int64()),
            pa.field("compiled_at", pa.float64()),
            pa.field("embedded", pa.bool_()),
            pa.field("vector", pa.list_(pa.float32(), settings.embed_dim())),
        ]
    )


def _table():
    global _db
    import lancedb

    with _lock:
        if _db is None:
            settings.lancedb_dir().mkdir(parents=True, exist_ok=True)
            _db = lancedb.connect(str(settings.lancedb_dir()))
        name = settings.semantic_table()
        try:
            return _db.open_table(name)
        except (FileNotFoundError, ValueError):
            return _db.create_table(name, schema=_schema())


def _scope(tenant_id: int, source_id: int) -> str:
    return f"tenant_id = {int(tenant_id)} AND source_id = {int(source_id)}"


def replace_source(tenant_id: int, source_id: int, rows: list[dict]) -> None:
    """Swaps a datasource's rows for a freshly compiled set."""
    table = _table()
    with _lock:
        table.delete(_scope(tenant_id, source_id))
        if rows:
            table.add(rows)


def delete_source(tenant_id: int, source_id: int) -> None:
    _table().delete(_scope(tenant_id, source_id))


def stored_manifest(tenant_id: int, source_id: int) -> tuple[dict, int, float] | None:
    """The stored manifest, its datasource version and when it was compiled."""
    rows = (
        _table()
        .search()
        .where(f"{_scope(tenant_id, source_id)} AND kind = 'manifest'")
        .select(["payload", "version", "compiled_at"])
        .limit(1)
        .to_list()
    )
    if not rows:
        return None
    return json.loads(rows[0]["payload"]), int(rows[0]["version"]), float(rows[0]["compiled_at"])


def search(tenant_id: int, source_id: int, vector: list[float], limit: int) -> list[dict]:
    return (
        _table()
        .search(vector)
        .where(f"{_scope(tenant_id, source_id)} AND kind != 'manifest' AND embedded = true", prefilter=True)
        .select(["kind", "model", "column", "text"])
        .limit(limit)
        .to_list()
    )


def is_embedded(tenant_id: int, source_id: int) -> bool:
    rows = (
        _table()
        .search()
        .where(f"{_scope(tenant_id, source_id)} AND kind = 'model' AND embedded = true")
        .select(["id"])
        .limit(1)
        .to_list()
    )
    return bool(rows)
