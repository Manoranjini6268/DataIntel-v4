"""Run a governed query against a datasource."""

from __future__ import annotations

from src.common.exception.errors import QueryFailed, QueryRejected
from src.core.conf import settings
from src.modules.manifest import manifest_service
from src.modules.manifest.entities.manifest_entity import Manifest
from src.modules.query.guard_service import guard
from src.modules.query.sql_error_hints import es_hint, mysql_hint
from src.modules.sources import source_service
from src.modules.sources.mysql_client import quote_ident

#: Values a column lookup returns.
MAX_VALUES = 25


def run(tenant_id: int, source_id: int, sql: str, max_rows: int | None = None, timeout_ms: int | None = None) -> dict:
    manifest = manifest_service.get_manifest(tenant_id, source_id)
    config = source_service.resolve(tenant_id, source_id)
    rows_cap = min(max_rows or settings.query_max_rows(), settings.query_max_rows())
    timeout = min(timeout_ms or settings.query_timeout_ms(), settings.query_timeout_ms())

    guarded = guard(sql, manifest, rows_cap)
    try:
        result = source_service.execute(config, guarded.sql, rows_cap, timeout)
    except QueryFailed as err:
        err.hint = mysql_hint(err.code, err.message) if manifest.type == "MYSQL" else es_hint(err.message)
        raise
    return {
        "columns": [{"name": c.name, "type": c.type} for c in result.columns],
        "rows": result.rows,
        "rowCount": len(result.rows),
        "truncated": result.truncated,
        "durationMs": result.duration_ms,
        "sql": guarded.sql,
        "transpiled": guarded.transpiled,
        "models": guarded.models,
    }


def values_sql(manifest: Manifest, model_name: str, column_name: str, contains: str | None) -> str:
    model = manifest.model(model_name)
    if model is None:
        raise QueryRejected("UNKNOWN_TABLE", f'There is no table or index named "{model_name}".')
    columns = {c.name.lower(): c for c in model.columns}
    column = columns.get(column_name.lower())
    if column is None and manifest.type != "MYSQL":
        # A text field's keyword sub-field ("title.keyword"): ES SQL groups the field itself by it.
        column = columns.get(column_name.lower().rpartition(".")[0])
    if column is None:
        raise QueryRejected("UNKNOWN_COLUMN", f'"{model.name}" has no column "{column_name}".',
                            f"Its columns: {', '.join(c.name for c in model.columns)}.")
    needle = (contains or "").replace("'", "''").lower()
    if manifest.type == "MYSQL":
        table, col = quote_ident(model.name), quote_ident(column.name)
        where = f"WHERE LOWER({col}) LIKE '%{needle}%'" if needle else f"WHERE {col} IS NOT NULL"
    else:
        table = '"' + model.name.replace('"', '""') + '"'
        col = ".".join('"' + part.replace('"', '""') + '"' for part in column.name.split("."))
        where = f"WHERE LCASE({col}) LIKE '%{needle}%'" if needle else f"WHERE {col} IS NOT NULL"
    return (
        f"SELECT {col} AS value, COUNT(*) AS row_count FROM {table} {where} "  # noqa: S608 - quoted identifiers
        f"GROUP BY {col} ORDER BY row_count DESC LIMIT {MAX_VALUES}"
    )


def values(tenant_id: int, source_id: int, model: str, column: str, contains: str | None) -> dict:
    manifest = manifest_service.get_manifest(tenant_id, source_id)
    return run(tenant_id, source_id, values_sql(manifest, model, column, contains), max_rows=MAX_VALUES)
