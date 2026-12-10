"""What the engine knows about a datasource once it is resolved from the catalog."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

SourceType = Literal["MYSQL", "ELASTICSEARCH"]


@dataclass(frozen=True)
class SourceConfig:
    """Connection details with the password already decrypted. Never serialised back out."""

    type: SourceType
    host: str
    port: int | None = None
    database: str | None = None
    username: str | None = None
    password: str | None = None
    use_ssl: bool = False
    #: Catalog identity — absent for an unsaved connection being tested.
    source_id: int | None = None
    tenant_id: int | None = None
    #: The row's updated_at, as epoch ms: a cached manifest or connection older than
    #: this belongs to the datasource's previous settings.
    version: int = 0

    @property
    def index_pattern(self) -> str:
        return (self.database or "").strip() or "*"


@dataclass
class ResultColumn:
    name: str
    #: number | string | date | boolean | unknown
    type: str


@dataclass
class QueryResult:
    columns: list[ResultColumn]
    rows: list[dict]
    truncated: bool
    duration_ms: int
    sql: str
