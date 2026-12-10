import pytest

from src.common.exception.errors import QueryRejected
from src.modules.query.guard_service import guard


@pytest.mark.parametrize(
    "sql",
    [
        "SELECT COUNT(*) FROM orders",
        "select c.name, sum(o.total) as revenue from orders o join customers c on c.id = o.customer_id "
        "group by c.name order by revenue desc limit 5",
        "WITH t AS (SELECT customer_id, SUM(total) s FROM orders GROUP BY customer_id) SELECT * FROM t",
        "SELECT DATE_FORMAT(ordered_at, '%Y-%m') AS m, COUNT(*) FROM orders GROUP BY m ORDER BY m",
        "SELECT country FROM customers UNION SELECT status FROM orders",
        "SELECT name FROM customers WHERE name = 'please delete me';",
    ],
)
def test_accepts_reads(sql, mysql_manifest):
    assert guard(sql, mysql_manifest, 1000).sql


@pytest.mark.parametrize(
    ("sql", "code"),
    [
        ("DELETE FROM orders", "NOT_READ_ONLY"),
        ("UPDATE orders SET total = 0", "NOT_READ_ONLY"),
        ("DROP TABLE orders", "NOT_READ_ONLY"),
        ("SELECT 1; DROP TABLE orders", "MULTIPLE_STATEMENTS"),
        ("SELECT SLEEP(10)", "FORBIDDEN_FUNCTION"),
        ("SELECT * FROM orders FOR UPDATE", "NOT_READ_ONLY"),
        ("SELECT * FROM invoices", "UNKNOWN_TABLE"),
        ("SELECT amount FROM orders", "UNKNOWN_COLUMN"),
        ("SELECT o.amount FROM orders o", "UNKNOWN_COLUMN"),
        ("   ", "EMPTY"),
    ],
)
def test_refuses(sql, code, mysql_manifest):
    with pytest.raises(QueryRejected) as caught:
        guard(sql, mysql_manifest, 1000)
    assert caught.value.code == code


def test_unknown_column_suggests_the_nearest(mysql_manifest):
    with pytest.raises(QueryRejected) as caught:
        guard("SELECT totl FROM orders", mysql_manifest, 1000)
    assert "total" in (caught.value.hint or "")


def test_adds_a_limit_past_the_cap_only_when_missing(mysql_manifest):
    assert guard("SELECT id FROM orders", mysql_manifest, 100).sql.endswith("LIMIT 101")
    assert guard("SELECT id FROM orders LIMIT 5", mysql_manifest, 100).sql.endswith("LIMIT 5")


def test_es_fields_and_quoted_index(es_manifest):
    sql = 'SELECT category, AVG(price) FROM "products-2026" GROUP BY category'
    assert guard(sql, es_manifest, 1000).sql == sql
    assert guard('SELECT "stock.warehouse" FROM "products-2026"', es_manifest, 1000)
    assert guard('SELECT name.keyword FROM "products-2026"', es_manifest, 1000)


def test_es_wrong_case_is_named(es_manifest):
    with pytest.raises(QueryRejected) as caught:
        guard('SELECT Category FROM "products-2026"', es_manifest, 1000)
    assert "category" in (caught.value.hint or "")


def test_es_backticks_are_transpiled(es_manifest):
    guarded = guard("SELECT category FROM `products-2026`", es_manifest, 1000)
    assert '"products-2026"' in guarded.sql
