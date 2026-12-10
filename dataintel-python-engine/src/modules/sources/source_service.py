"""Resolve a datasource and reach it: the one place that knows which client a type uses."""

from __future__ import annotations

from src.modules.sources import catalog_repository, mysql_client
from src.modules.sources.entities import QueryResult, SourceConfig
from src.modules.sources.es_client import EsClient


def resolve(tenant_id: int, source_id: int) -> SourceConfig:
    return catalog_repository.get_source(tenant_id, source_id)


def test(config: SourceConfig) -> dict:
    if config.type == "MYSQL":
        return mysql_client.test(config)
    return EsClient(config).test()


def reflect(config: SourceConfig) -> dict:
    if config.type == "MYSQL":
        return mysql_client.reflect(config)
    return EsClient(config).reflect()


def execute(config: SourceConfig, sql: str, max_rows: int, timeout_ms: int) -> QueryResult:
    if config.type == "MYSQL":
        return mysql_client.execute(config, sql, max_rows, timeout_ms)
    return EsClient(config).execute(sql, max_rows, timeout_ms)
