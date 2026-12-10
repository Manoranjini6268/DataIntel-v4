"""Resolves a datasource id into connection details, within one tenant.

The API sends a tenant id and a datasource id, never a connection string. The row is
looked up by BOTH, so an id that belongs to another tenant resolves to nothing — the
same rule cdmp-python-engine applies to a source outside the caller's accounts.
"""

from __future__ import annotations

from src.common.exception.errors import CatalogError
from src.common.security.crypto import decrypt_secret
from src.core.conf import settings
from src.database.db import catalog_connection
from src.modules.sources.entities import SourceConfig

_COLUMNS = (
    "id, tenant_id, type, host, port, database_name, username, password_encrypted, use_ssl, "
    "UNIX_TIMESTAMP(updated_at) * 1000 AS version"
)


def get_source(tenant_id: int, source_id: int) -> SourceConfig:
    try:
        with catalog_connection() as connection, connection.cursor() as cursor:
            cursor.execute(
                f"SELECT {_COLUMNS} FROM datasource WHERE id = %s AND tenant_id = %s",  # noqa: S608 - fixed columns
                (source_id, tenant_id),
            )
            row = cursor.fetchone()
    except Exception as err:  # noqa: BLE001 - the catalog being down is reported, not raised raw
        raise CatalogError("CATALOG_UNAVAILABLE", f"the catalog database could not be read: {err}") from err
    if not row:
        raise CatalogError("SOURCE_NOT_FOUND", f"datasource {source_id} does not exist for this tenant")
    return config_from_row(row)


def config_from_row(row: dict) -> SourceConfig:
    return SourceConfig(
        source_id=int(row["id"]),
        tenant_id=int(row["tenant_id"]),
        type=row["type"],
        host=row["host"],
        port=row.get("port"),
        database=row.get("database_name"),
        username=row.get("username"),
        password=decrypt_secret(row.get("password_encrypted"), settings.encryption_key()) or None,
        use_ssl=bool(row.get("use_ssl")),
        version=int(row.get("version") or 0),
    )
