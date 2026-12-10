from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class SourceRef(BaseModel):
    """Which datasource, within which tenant. All a caller ever sends to address one."""

    tenantId: int = Field(ge=1)  # noqa: N815
    sourceId: int = Field(ge=1)  # noqa: N815


class TestConnectionRequest(BaseModel):
    """An unsaved connection form. `sourceId` reuses that datasource's stored password
    when no password is typed (editing a saved datasource)."""

    tenantId: int = Field(ge=1)  # noqa: N815
    type: Literal["MYSQL", "ELASTICSEARCH"]
    host: str
    port: int | None = None
    database: str | None = None
    username: str | None = None
    password: str | None = None
    useSsl: bool = False  # noqa: N815
    sourceId: int | None = None  # noqa: N815
