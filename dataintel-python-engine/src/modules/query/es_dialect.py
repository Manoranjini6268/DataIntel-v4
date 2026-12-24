"""A sqlglot dialect for Elasticsearch SQL.

Elasticsearch speaks a real SQL grammar over its `_sql` endpoint, but sqlglot
ships no dialect for it. Without one the guard would have to
parse an Elasticsearch source as ``postgres``,
and generate SQL the `_sql` endpoint rejects.

The grammar is closest to Postgres — double-quoted identifiers, single-quoted
literals, `LIMIT n` — so it derives from that and overrides only where
Elasticsearch differs:

* ``DATETIME`` is the type name it casts to; Postgres would render
  ``TIMESTAMP``, which the `_sql` parser rejects.
* ``OFFSET`` does not exist, so it is dropped rather than emitted as something
  the source will reject. Callers are refused earlier, where the refusal can
  explain itself; this is the backstop.
* Missing values sort as the *largest* values: last ascending, but FIRST
  descending, so ``ORDER BY total_spent DESC LIMIT 5`` returns a profile with no
  spend among the top five. ``NULL_ORDERING`` says so, which is what lets the
  generator emit the explicit ``NULLS LAST`` when a query asks for it —
  the `_sql` endpoint accepts it on fields and aggregates alike (verified on 8.8).
* An interval keeps its unit outside the quoted amount, ``INTERVAL '7' DAY``;
  the Postgres single-string ``INTERVAL '7 DAY'`` does not parse (verified on 8.8).

Importing this module registers the dialect — sqlglot's metaclass keys it by the
lowercased class name, which is the ``elasticsearch`` dialect name
the query guard reads with.
"""

from __future__ import annotations

from typing import ClassVar

from sqlglot import exp
from sqlglot.dialects.postgres import Postgres

#: The registered dialect name. Named here so nothing has to hardcode a second
#: copy of the string.
DIALECT_NAME = "elasticsearch"


class Elasticsearch(Postgres):
    """Elasticsearch SQL (the `_sql` endpoint's grammar)."""

    NULL_ORDERING = "nulls_are_large"

    class Tokenizer(Postgres.Tokenizer):
        # Elasticsearch SQL quotes an identifier with double quotes OR backquotes,
        # and models reach for backquotes on any name with a space in it
        # (`traits.\`Lifetime Revenue\``). Postgres knows only double quotes, so
        # that query — valid against the cluster — failed to parse here. Both are
        # read; the generator still writes double quotes.
        IDENTIFIERS: ClassVar[list] = ['"', "`"]

    class Parser(Postgres.Parser):
        # sqlglot reads MATCH( as MySQL's `MATCH (a, b) AGAINST ('words')` and refused
        # Elasticsearch's own `MATCH(field, 'words')`. Here it is a plain function.
        FUNCTION_PARSERS: ClassVar[dict] = {k: v for k, v in Postgres.Parser.FUNCTION_PARSERS.items() if k != "MATCH"}

    class Generator(Postgres.Generator):
        # Postgres writes `INTERVAL '7 DAY'`, one string, which the `_sql` parser
        # refuses ("missing {'DAY', ...}"): every "in the last 7 days" failed.
        # Elasticsearch needs the unit outside the quotes: `INTERVAL '7' DAY`.
        SINGLE_STRING_INTERVAL = False

        TYPE_MAPPING: ClassVar[dict] = {
            **Postgres.Generator.TYPE_MAPPING,
            exp.DataType.Type.TIMESTAMP: "DATETIME",
            exp.DataType.Type.TIMESTAMPTZ: "DATETIME",
            exp.DataType.Type.DATETIME: "DATETIME",
            # Postgres spells both `DOUBLE PRECISION`, which the `_sql` parser
            # rejects ("extraneous input 'PRECISION'") — so every percentage
            # written as `COUNT(...) / CAST(COUNT(*) AS FLOAT)` failed.
            exp.DataType.Type.DOUBLE: "DOUBLE",
            exp.DataType.Type.FLOAT: "FLOAT",
        }

        def datatype_sql(self, expression: exp.DataType) -> str:
            """`DECIMAL(10, 2)` is refused outright; Elasticsearch decimals are doubles."""
            if expression.is_type(exp.DataType.Type.DECIMAL):
                return "DOUBLE"
            return super().datatype_sql(expression)

        def offset_sql(self, expression: exp.Offset) -> str:
            """Elasticsearch SQL has no OFFSET; paging is cursor-based."""
            return ""
