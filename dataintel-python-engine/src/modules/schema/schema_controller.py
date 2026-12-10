from __future__ import annotations

from fastapi import APIRouter
from pydantic import Field

from src.common.response.response_schema import Envelope, run
from src.modules.schema import schema_service
from src.modules.sources.dto.source_dto import SourceRef

router = APIRouter(prefix="/schema")


class ContextRequest(SourceRef):
    question: str = ""
    budget: int = Field(default=schema_service.DEFAULT_BUDGET, ge=1000, le=200_000)


class DescribeRequest(SourceRef):
    models: list[str] = Field(default_factory=list, max_length=20)
    search: str | None = None


@router.post("/context", response_model=Envelope)
def context(body: ContextRequest) -> Envelope:
    """The schema text one agent turn starts from."""
    return run(lambda: schema_service.context(body.tenantId, body.sourceId, body.question, body.budget))


@router.post("/describe", response_model=Envelope)
def describe(body: DescribeRequest) -> Envelope:
    """Full columns of named models, plus the models a search finds."""
    return run(lambda: schema_service.describe(body.tenantId, body.sourceId, body.models, body.search))
