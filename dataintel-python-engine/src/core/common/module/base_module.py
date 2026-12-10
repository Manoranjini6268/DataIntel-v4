from typing import Any, ClassVar

from fastapi import APIRouter


class BaseModule:
    """
    NestJS-style Module definition for FastAPI.

    Encapsulates controllers, services, repositories, and submodules.
    Provides automated route aggregation via `get_router()`.

    Example:
        ```python
        class SchemaModule(BaseModule):
            prefix = ""
            tags = ["Schema"]
            controllers = [schema_router]
            providers = [schema_index_repository]
            imports = []
        ```
    """

    # ClassVar, not instance state: a module is never instantiated. It is a
    # declaration read once at startup by `get_router`, which is also why a
    # subclass may safely replace these lists rather than copy them.
    prefix: ClassVar[str] = ""
    tags: ClassVar[list[str]] = []
    controllers: ClassVar[list[APIRouter]] = []
    imports: ClassVar[list[type["BaseModule"]]] = []
    providers: ClassVar[list[Any]] = []
    dependencies: ClassVar[list[Any] | None] = None

    @classmethod
    def get_router(cls) -> APIRouter:
        """
        Build and aggregate all controllers and imported submodules into a unified APIRouter.
        """
        router = APIRouter(
            prefix=cls.prefix,
            tags=cls.tags,
            dependencies=cls.dependencies or [],
        )

        # Include controllers
        for controller in cls.controllers:
            if isinstance(controller, APIRouter):
                router.include_router(controller)
            elif hasattr(controller, "router") and isinstance(controller.router, APIRouter):
                router.include_router(controller.router)

        # Include imported sub-modules recursively
        for sub_module in cls.imports:
            sub_router = sub_module.get_router()
            router.include_router(sub_router)

        return router
