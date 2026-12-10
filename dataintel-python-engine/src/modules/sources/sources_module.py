from src.core.common.module.base_module import BaseModule
from src.modules.sources.sources_controller import router


class SourcesModule(BaseModule):
    tags = ["Sources"]
    controllers = [router]
