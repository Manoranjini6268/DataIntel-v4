from src.core.common.module.base_module import BaseModule
from src.modules.manifest.manifest_controller import router


class ManifestModule(BaseModule):
    tags = ["Manifest"]
    controllers = [router]
