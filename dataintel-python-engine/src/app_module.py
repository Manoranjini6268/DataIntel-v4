from src.core.common.module.base_module import BaseModule
from src.core.common.guards.engine_key_guard import DependsEngineKey
from src.modules.health.health_module import HealthModule
from src.modules.manifest.manifest_module import ManifestModule
from src.modules.query.query_module import QueryModule
from src.modules.schema.schema_module import SchemaModule
from src.modules.sources.sources_module import SourcesModule


class EngineModule(BaseModule):
    """The versioned surface the API calls. Every route requires X-Engine-Key."""

    prefix = "/v1"
    dependencies = [DependsEngineKey]
    imports = [SourcesModule, ManifestModule, SchemaModule, QueryModule]


class AppModule(BaseModule):
    """Root module. `/healthz` stays unversioned and unauthenticated."""

    prefix = ""
    imports = [HealthModule, EngineModule]
