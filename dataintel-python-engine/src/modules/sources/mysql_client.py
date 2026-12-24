"""A MySQL datasource: test, reflect and run read-only queries.

Every query runs inside START TRANSACTION READ ONLY with max_execution_time set —
the query guard keeps writes out, and the transaction makes sure of it.
"""

from __future__ import annotations

import datetime as dt
import decimal
import re
import time

import pymysql
import pymysql.cursors
from pymysql.constants import FIELD_TYPE

from src.common.exception.errors import ConnectionFailed, QueryFailed
from src.modules.sources.host_policy import address_for
from src.modules.sources.entities import QueryResult, ResultColumn, SourceConfig

#: Text columns on tables larger than this are not sampled for their values.
MAX_SAMPLED_TABLE_ROWS = 500_000
#: A column with more distinct values than this gets no `values` list.
MAX_LISTED_VALUES = 12
MAX_SAMPLED_COLUMNS = 150
_SAMPLEABLE = re.compile(r"^(varchar|char|tinytext|text|enum|set)", re.IGNORECASE)
_UNSAMPLED = re.compile(
    r"(^|_)(id|uuid|guid|email|phone|mobile|name|first_name|last_name|address|street|url|password|token|hash|"
    r"description|comment|notes?|body|content|title)$",
    re.IGNORECASE,
)

_NUMBER = {
    FIELD_TYPE.DECIMAL, FIELD_TYPE.NEWDECIMAL, FIELD_TYPE.TINY, FIELD_TYPE.SHORT, FIELD_TYPE.LONG,
    FIELD_TYPE.FLOAT, FIELD_TYPE.DOUBLE, FIELD_TYPE.LONGLONG, FIELD_TYPE.INT24, FIELD_TYPE.YEAR,
}  # fmt: skip
_DATE = {FIELD_TYPE.DATE, FIELD_TYPE.DATETIME, FIELD_TYPE.TIMESTAMP, FIELD_TYPE.NEWDATE}


def quote_ident(name: str) -> str:
    return "`" + name.replace("`", "``") + "`"


def _connect(config: SourceConfig, read_timeout: int | None = None) -> pymysql.connections.Connection:
    # The address that was checked is the one connected to, so DNS cannot change in between.
    address = address_for(config.host, int(config.port or 3306))
    try:
        return pymysql.connect(
            host=address,
            port=int(config.port or 3306),
            user=config.username or None,
            password=config.password or "",
            database=config.database or None,
            ssl={"ssl": {}} if config.use_ssl else None,
            connect_timeout=10,
            read_timeout=read_timeout,
            charset="utf8mb4",
            cursorclass=pymysql.cursors.DictCursor,
        )
    except pymysql.err.OperationalError as err:
        raise ConnectionFailed(*_connection_error(err, config)) from err


def _connection_error(err: pymysql.err.OperationalError, config: SourceConfig) -> tuple[str, str]:
    code = err.args[0] if err.args else None
    if code == 1045:
        return "ACCESS_DENIED", "Access denied: check the username and password."
    if code == 1049:
        return "UNKNOWN_DATABASE", f'Database "{config.database}" does not exist on this server.'
    if code == 1044:
        return "DATABASE_ACCESS_DENIED", f'This user may not read database "{config.database}".'
    if code in (2003, 2005):
        return (
            "UNREACHABLE",
            f"Nothing is listening at {config.host}:{config.port or 3306}. Check the host and port, "
            "and that the server is running.",
        )
    return "CONNECTION_FAILED", str(err)


def test(config: SourceConfig) -> dict:
    connection = _connect(config)
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT VERSION() AS version, DATABASE() AS db")
            row = cursor.fetchone() or {}
    finally:
        connection.close()
    if not row.get("db"):
        return {"ok": False, "message": "Connected, but no database is selected. Enter a database name."}
    return {"ok": True, "serverVersion": f"MySQL {row['version']}"}


def reflect(config: SourceConfig) -> dict:
    """Tables, columns, keys and declared foreign keys from information_schema."""
    connection = _connect(config, read_timeout=60)
    try:
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT TABLE_NAME AS name, TABLE_TYPE AS type, TABLE_ROWS AS rowEstimate, TABLE_COMMENT AS comment "
                "FROM information_schema.TABLES WHERE TABLE_SCHEMA = %s ORDER BY TABLE_NAME",
                (config.database,),
            )
            tables = cursor.fetchall()
            cursor.execute(
                "SELECT TABLE_NAME AS tableName, COLUMN_NAME AS name, COLUMN_TYPE AS type, IS_NULLABLE AS nullable, "
                "COLUMN_KEY AS columnKey, COLUMN_COMMENT AS comment FROM information_schema.COLUMNS "
                "WHERE TABLE_SCHEMA = %s ORDER BY TABLE_NAME, ORDINAL_POSITION",
                (config.database,),
            )
            columns = cursor.fetchall()
            cursor.execute(
                "SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName, REFERENCED_TABLE_NAME AS refTable, "
                "REFERENCED_COLUMN_NAME AS refColumn FROM information_schema.KEY_COLUMN_USAGE "
                "WHERE TABLE_SCHEMA = %s AND REFERENCED_TABLE_NAME IS NOT NULL",
                (config.database,),
            )
            foreign_keys = cursor.fetchall()

        by_table: dict[str, list[dict]] = {}
        for column in columns:
            by_table.setdefault(column["tableName"], []).append(
                {
                    "name": column["name"],
                    "type": column["type"],
                    "nullable": column["nullable"] == "YES",
                    "primaryKey": column["columnKey"] == "PRI",
                    "comment": column["comment"] or None,
                    "values": _enum_values(column["type"]),
                }
            )
        models = [
            {
                "name": table["name"],
                "kind": "view" if table["type"] == "VIEW" else "table",
                "rowEstimate": None if table["rowEstimate"] is None else int(table["rowEstimate"]),
                "comment": table["comment"] or None,
                "columns": by_table.get(table["name"], []),
            }
            for table in tables
        ]
        relationships = [
            {
                "fromModel": fk["tableName"],
                "fromColumn": fk["columnName"],
                "toModel": fk["refTable"],
                "toColumn": fk["refColumn"],
            }
            for fk in foreign_keys
        ]
        _sample_values(connection, models)
        return {"models": models, "relationships": relationships}
    finally:
        connection.close()


def _enum_values(column_type: str) -> list[str] | None:
    match = re.match(r"^(?:enum|set)\((.*)\)$", column_type or "", re.IGNORECASE)
    if not match:
        return None
    return [value.replace("''", "'") for value in re.findall(r"'((?:[^']|'')*)'", match.group(1))]


def _sample_values(connection: pymysql.connections.Connection, models: list[dict]) -> None:
    """Lists the values of low-cardinality text columns, so the agent filters on 'PAID', not 'paid'."""
    budget = MAX_SAMPLED_COLUMNS
    with connection.cursor() as cursor:
        cursor.execute("SET SESSION max_execution_time = 2000")
        for model in models:
            if model["kind"] != "table" or (model["rowEstimate"] or 0) > MAX_SAMPLED_TABLE_ROWS:
                continue
            for column in model["columns"]:
                if budget <= 0:
                    return
                if column["values"] or column["primaryKey"]:
                    continue
                if not _SAMPLEABLE.match(column["type"]) or _UNSAMPLED.search(column["name"]):
                    continue
                budget -= 1
                name, table = quote_ident(column["name"]), quote_ident(model["name"])
                try:
                    cursor.execute(
                        f"SELECT DISTINCT {name} AS v FROM {table} "  # noqa: S608 - quoted identifiers
                        f"WHERE {name} IS NOT NULL AND {name} <> '' LIMIT {MAX_LISTED_VALUES + 1}"
                    )
                    rows = cursor.fetchall()
                except pymysql.err.MySQLError:
                    continue
                if 0 < len(rows) <= MAX_LISTED_VALUES:
                    column["values"] = sorted(str(row["v"]) for row in rows)


def execute(config: SourceConfig, sql: str, max_rows: int, timeout_ms: int) -> QueryResult:
    connection = _connect(config, read_timeout=max(5, timeout_ms // 1000 + 5))
    started = time.monotonic()
    try:
        with connection.cursor() as cursor:
            cursor.execute(f"SET SESSION max_execution_time = {int(timeout_ms)}")
            cursor.execute("START TRANSACTION READ ONLY")
            try:
                cursor.execute(sql)
            except pymysql.err.MySQLError as err:
                code = err.args[0] if err.args else None
                message = err.args[1] if len(err.args) > 1 else str(err)
                raise QueryFailed(f"MYSQL_{code}", str(message)) from err
            rows = cursor.fetchmany(max_rows + 1)
            description = cursor.description or []
            connection.rollback()
    finally:
        connection.close()

    truncated = len(rows) > max_rows
    return QueryResult(
        columns=[ResultColumn(name=d[0], type=_column_type(d)) for d in description],
        rows=[{key: json_value(value) for key, value in row.items()} for row in rows[:max_rows]],
        truncated=truncated,
        duration_ms=int((time.monotonic() - started) * 1000),
        sql=sql,
    )


def _column_type(description: tuple) -> str:
    type_code, length = description[1], description[3]
    if type_code == FIELD_TYPE.TINY and length == 1:
        return "boolean"
    if type_code in _NUMBER:
        return "number"
    if type_code in _DATE:
        return "date"
    return "string"


def json_value(value: object) -> object:
    """A driver value as JSON: decimals as numbers, dates as the source wrote them."""
    if isinstance(value, decimal.Decimal):
        return int(value) if value == value.to_integral_value() and abs(value) < 2**53 else float(value)
    if isinstance(value, dt.datetime):
        return value.strftime("%Y-%m-%d %H:%M:%S") if value.time() != dt.time() else value.strftime("%Y-%m-%d")
    if isinstance(value, dt.date):
        return value.isoformat()
    if isinstance(value, dt.timedelta):
        return str(value)
    if isinstance(value, (bytes, bytearray)):
        return value.decode("utf-8", "replace") if len(value) != 1 else bool(value[0])
    return value
