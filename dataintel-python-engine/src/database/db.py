"""The catalog connection: the API's own MySQL database, read-only use.

The engine reads one table from it — `datasource` — to resolve a datasource id into
connection details. It never writes.
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager

import pymysql
import pymysql.cursors

from src.core.conf import settings


@contextmanager
def catalog_connection() -> Iterator[pymysql.connections.Connection]:
    cfg = settings.db()
    connection = pymysql.connect(
        host=cfg["host"],
        port=cfg["port"],
        user=cfg["user"],
        password=cfg["password"],
        database=cfg["database"],
        cursorclass=pymysql.cursors.DictCursor,
        connect_timeout=5,
        read_timeout=10,
        charset="utf8mb4",
        autocommit=True,
    )
    try:
        yield connection
    finally:
        connection.close()
