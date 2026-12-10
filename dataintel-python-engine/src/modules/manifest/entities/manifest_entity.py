"""The compiled semantic model of a datasource — an MDL-like manifest, as in Wren AI
and cdmp-python-engine: models, their columns, and the relationships between them.
"""

from __future__ import annotations

from pydantic import BaseModel


class ManifestColumn(BaseModel):
    name: str
    #: The source's own type: `varchar(255)`, `decimal(10,2)`, `keyword`, `date`…
    type: str
    nullable: bool | None = None
    primaryKey: bool | None = None  # noqa: N815 - crosses into TypeScript unchanged
    #: `model.column` this column references — from a declared foreign key only.
    references: str | None = None
    comment: str | None = None
    #: Every value the column holds, when there are few enough to list.
    values: list[str] | None = None


class ManifestModel(BaseModel):
    name: str
    kind: str  # table | view | index
    rowEstimate: int | None = None  # noqa: N815
    comment: str | None = None
    columns: list[ManifestColumn]


class ManifestRelationship(BaseModel):
    """A declared foreign key — never guessed from column names."""

    fromModel: str  # noqa: N815
    fromColumn: str  # noqa: N815
    toModel: str  # noqa: N815
    toColumn: str  # noqa: N815


class Manifest(BaseModel):
    sourceId: int  # noqa: N815
    tenantId: int  # noqa: N815
    type: str  # MYSQL | ELASTICSEARCH
    #: The MySQL database, or the Elasticsearch index pattern.
    database: str
    #: The sqlglot dialect queries against this source are read and written in.
    dialect: str
    models: list[ManifestModel]
    relationships: list[ManifestRelationship]
    version: int
    compiledAt: float  # noqa: N815

    def model(self, name: str) -> ManifestModel | None:
        lowered = name.lower()
        return next((m for m in self.models if m.name.lower() == lowered), None)
