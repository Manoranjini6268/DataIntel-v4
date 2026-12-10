from src.core.common.module.base_module import BaseModule
from src.modules.schema.schema_controller import router


class SchemaModule(BaseModule):
    tags = ["Schema"]
    controllers = [router]
