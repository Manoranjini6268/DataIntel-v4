import pytest

from src.modules.manifest.entities.manifest_entity import Manifest


def _model(name, columns, kind="table"):
    return {"name": name, "kind": kind, "rowEstimate": 10, "columns": [{"name": c, "type": t} for c, t in columns]}


@pytest.fixture
def mysql_manifest() -> Manifest:
    return Manifest(
        sourceId=1, tenantId=1, type="MYSQL", database="shop", dialect="mysql",
        models=[
            _model("customers", [("id", "int"), ("name", "varchar(100)"), ("country", "varchar(2)")]),
            _model("orders", [("id", "int"), ("customer_id", "int"), ("total", "decimal(10,2)"), ("status", "enum"), ("ordered_at", "datetime")]),
        ],
        relationships=[{"fromModel": "orders", "fromColumn": "customer_id", "toModel": "customers", "toColumn": "id"}],
        version=1, compiledAt=0,
    )  # fmt: skip


@pytest.fixture
def es_manifest() -> Manifest:
    return Manifest(
        sourceId=2, tenantId=1, type="ELASTICSEARCH", database="*", dialect="elasticsearch",
        models=[
            _model("products-2026", [("name", "text"), ("category", "keyword"), ("price", "double"), ("stock.warehouse", "keyword")], "index"),
        ],
        relationships=[], version=1, compiledAt=0,
    )  # fmt: skip
