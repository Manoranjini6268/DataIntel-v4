from __future__ import annotations

from fastapi import APIRouter

from src.common.response.response_schema import Envelope, run
from src.modules.manifest import manifest_service
from src.modules.sources.dto.source_dto import SourceRef

router = APIRouter(prefix="/manifest")


class ManifestRequest(SourceRef):
    refresh: bool = False


@router.post("", response_model=Envelope)
def manifest(body: ManifestRequest) -> Envelope:
    """The datasource's compiled manifest; `refresh` reflects the source again and re-indexes it."""
    return run(lambda: manifest_service.get_manifest(body.tenantId, body.sourceId, body.refresh).model_dump())
