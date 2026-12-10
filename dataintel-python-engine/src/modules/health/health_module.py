from fastapi import APIRouter

from src import __version__
from src.core.common.module.base_module import BaseModule
from src.core.conf import settings

router = APIRouter()


@router.get("/healthz", tags=["Health"])
def healthz() -> dict:
    return {
        "status": "ok",
        "version": __version__,
        "encryptionKeyConfigured": bool(settings.encryption_key()),
        "engineKeyRequired": bool(settings.api_key()),
    }


class HealthModule(BaseModule):
    controllers = [router]
