from src.core.common.module.base_module import BaseModule
from src.modules.query.query_controller import router


class QueryModule(BaseModule):
    tags = ["Query"]
    controllers = [router]
