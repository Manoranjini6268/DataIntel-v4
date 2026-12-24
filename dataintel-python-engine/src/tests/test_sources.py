from src.modules.schema.retrieval_service import lexical
from src.modules.sources.es_client import flatten
from src.modules.sources.mysql_client import _enum_values, json_value


def test_flatten_dots_nested_fields_and_notes_text_subfields():
    columns = flatten(
        {
            "title": {"type": "text", "fields": {"keyword": {"type": "keyword"}}},
            "customer": {"properties": {"city": {"type": "keyword"}}},
        }
    )
    names = {c["name"]: c for c in columns}
    assert "customer.city" in names
    assert "title.keyword" in names["title"]["comment"]


def test_enum_values():
    assert _enum_values("enum('PAID','REFUNDED','it''s')") == ["PAID", "REFUNDED", "it's"]


def test_json_values():
    import datetime as dt
    import decimal

    assert json_value(decimal.Decimal("12.50")) == 12.5
    assert json_value(decimal.Decimal("3")) == 3
    assert json_value(dt.datetime(2026, 1, 5)) == "2026-01-05"
    assert json_value(dt.datetime(2026, 1, 5, 9, 30)) == "2026-01-05 09:30:00"


def test_lexical_ranks_by_name_first(mysql_manifest):
    assert lexical(mysql_manifest, "total orders by status")[0] == "orders"


def test_es_dates_at_midnight_read_as_days():
    from src.modules.sources.es_client import es_value

    assert es_value("2025-01-01T00:00:00.000Z") == "2025-01-01"
    assert es_value("2025-01-01T09:30:00.000Z") == "2025-01-01T09:30:00.000Z"
    assert es_value(3) == 3


def test_es_order_by_hint():
    from src.modules.query.sql_error_hints import es_hint

    hint = es_hint("line 1:142: Cannot order by non-grouped column [revenue]")
    assert "bare aggregate" in hint
    assert "AVG(CASE WHEN" in hint
