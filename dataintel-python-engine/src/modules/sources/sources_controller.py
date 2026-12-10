from __future__ import annotations

from fastapi import APIRouter

from src.common.response.response_schema import Envelope, run
from src.modules.manifest import manifest_service
from src.modules.sources import source_service
from src.modules.sources.dto.source_dto import SourceRef, TestConnectionRequest
from src.modules.sources.entities import SourceConfig

router = APIRouter(prefix="/sources")


@router.post("/test", response_model=Envelope)
def test_saved(body: SourceRef) -> Envelope:
    """Test a saved datasource, resolved within the tenant."""
    return run(lambda: source_service.test(source_service.resolve(body.tenantId, body.sourceId)))


@router.post("/test-connection", response_model=Envelope)
def test_connection(body: TestConnectionRequest) -> Envelope:
    """Test connection details that are not saved yet."""

    def operation() -> dict:
        password = body.password
        if not password and body.sourceId:
            password = source_service.resolve(body.tenantId, body.sourceId).password
        config = SourceConfig(
            type=body.type,
            host=body.host.strip(),
            port=body.port,
            database=(body.database or "").strip() or ("*" if body.type == "ELASTICSEARCH" else None),
            username=(body.username or "").strip() or None,
            password=password,
            use_ssl=body.useSsl,
        )
        return source_service.test(config)

    return run(operation)


@router.post("/forget", response_model=Envelope)
def forget(body: SourceRef) -> Envelope:
    """Drop a deleted datasource's manifest and vectors."""
    return run(lambda: manifest_service.forget(body.tenantId, body.sourceId))
