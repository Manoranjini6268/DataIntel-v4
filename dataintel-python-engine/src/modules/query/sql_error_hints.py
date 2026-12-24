"""How to fix a query the datasource refused — added to the error the agent sees.

A raw database message names the problem but not the rewrite, and a retry without one
is a guess. Generic: these read the error, never a particular schema. MySQL's
collation and GROUP BY hints are cdmp-python-engine's.
"""

from __future__ import annotations

import re

_COLLATION_MIX = re.compile(r"Illegal mix of collations \((\w+),\w+\) and \((\w+),\w+\)", re.IGNORECASE)

_MYSQL_HINTS = {
    1054: "A column does not exist. Check the names with datasource_describe_tables and run it again.",
    1146: "A table does not exist. Use only tables from the schema.",
    1055: "Every selected column that is not aggregated must be in GROUP BY (ONLY_FULL_GROUP_BY). "
    "Group by it, or wrap it in an aggregate such as MIN().",
    1052: "A column name is ambiguous between joined tables: prefix it with its table alias.",
    1064: "MySQL could not parse the query. Check the syntax near the position it names.",
    3024: "The query took too long. Filter it more narrowly, aggregate, or join large tables only on keys.",
    1140: "Mixing aggregates with plain columns needs a GROUP BY for the plain columns.",
    1111: "An aggregate cannot be used in WHERE: move that condition to HAVING.",
}


def mysql_hint(code: str, message: str) -> str:
    match = _COLLATION_MIX.search(message or "")
    if match:
        return (
            f"Two text values with different collations ({match.group(1)} and {match.group(2)}) were compared. "
            "Put COLLATE <the table column's collation> on the literal side, or filter on the column directly."
        )
    try:
        number = int(code.split("_")[-1])
    except ValueError:
        number = 0
    return _MYSQL_HINTS.get(number, "Read the error, correct the query and run it again.")


def es_hint(message: str) -> str:
    text = message or ""
    if re.search(r"Unknown column|Unknown index|Unknown table", text, re.IGNORECASE):
        return ("A field or index does not exist. Field names are case-sensitive; nested fields are dotted "
                '(address.city); quote index names with "-" in double quotes.')
    if re.search(r"text field|cannot (be )?(used|sort|group)|No keyword/multi-field defined", text, re.IGNORECASE):
        return ("That field is full-text: it cannot be grouped or sorted. Use its keyword sub-field or another "
                "keyword field; filter text with MATCH(field, 'words').")
    if re.search(r"Cannot order by non-grouped column", text, re.IGNORECASE):
        return ("ES SQL orders by a grouped column or a bare aggregate (ORDER BY SUM(amount) DESC), not by an "
                "expression over one: drop ROUND() from the ordered column or order by the aggregate itself. "
                "Write a rate as one aggregate: AVG(CASE WHEN status = 'x' THEN 100.0 ELSE 0 END).")
    if re.search(r"line \d+:\d+", text):
        return ("ES SQL could not parse it. ES SQL has no JOINs or subqueries in FROM, quotes identifiers with "
                "double quotes and strings with single quotes, and buckets dates with DATE_TRUNC or HISTOGRAM.")
    if re.search(r"timed? ?out", text, re.IGNORECASE):
        return "The query took too long; narrow it with a filter or aggregate."
    return "Read the error, correct the query and run it again."
