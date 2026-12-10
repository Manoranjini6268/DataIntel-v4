from __future__ import annotations

from fastapi import APIRouter
from pydantic import Field

from src.common.response.response_schema import Envelope, run
from src.modules.query import query_service
from src.modules.sources.dto.source_dto import SourceRef

router = APIRouter(prefix="/query")


class RunRequest(SourceRef):
    sql: str
    maxRows: int | None = Field(default=None, ge=1)  # noqa: N815
    timeoutMs: int | None = Field(default=None, ge=1000)  # noqa: N815


class ValuesRequest(SourceRef):
    model: str
    column: str
    contains: str | None = None


@router.post("/run", response_model=Envelope)
def run_query(body: RunRequest) -> Envelope:
    """Validate one read-only SELECT against the manifest and run it under the row and time caps."""
    return run(lambda: query_service.run(body.tenantId, body.sourceId, body.sql, body.maxRows, body.timeoutMs))


@router.post("/values", response_model=Envelope)
def column_values(body: ValuesRequest) -> Envelope:
    """The most common values of one column, with how many rows hold each."""
    return run(lambda: query_service.values(body.tenantId, body.sourceId, body.model, body.column, body.contains))
