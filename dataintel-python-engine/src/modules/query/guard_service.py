"""Governs a query before it reaches a datasource, with sqlglot.

A statement is accepted only when it is ONE read-only SELECT (or WITH … SELECT, or a
UNION of selects) whose tables are models of the manifest and whose columns are columns
of those models. A refusal names what is wrong and the nearest real names, so the agent
can correct the query and run it again. MySQL statements without a LIMIT get one just
past the row cap, which tells a full result from a truncated one.

A query written in the other dialect (backticks for Elasticsearch, double quotes for
MySQL) is transpiled to the datasource's dialect.
"""

from __future__ import annotations

import difflib
import fnmatch
from dataclasses import dataclass

import sqlglot
from sqlglot import exp
from sqlglot.errors import ParseError

from src.common.exception.errors import QueryRejected
from src.modules.manifest.entities.manifest_entity import Manifest, ManifestModel
from src.modules.query import es_dialect  # noqa: F401 - registers the elasticsearch dialect

_WRITE_NODES = tuple(
    node
    for node in (
        getattr(exp, name, None)
        for name in ("Insert", "Update", "Delete", "Drop", "Create", "Alter", "AlterTable", "Merge", "TruncateTable", "Command", "Set", "Use", "Grant", "Revoke", "LoadData")
    )
    if isinstance(node, type)
)
_SET_OPERATION = getattr(exp, "SetOperation", exp.Union)
_FORBIDDEN_FUNCTIONS = {"SLEEP", "BENCHMARK", "LOAD_FILE", "GET_LOCK", "RELEASE_LOCK"}


@dataclass
class GuardedQuery:
    sql: str
    models: list[str]
    transpiled: bool = False


def guard(sql: str, manifest: Manifest, max_rows: int) -> GuardedQuery:
    statement = (sql or "").strip().rstrip(";").strip()
    if not statement:
        raise QueryRejected("EMPTY", "The query is empty.")

    expression, transpiled = _parse(statement, manifest.dialect)
    # Elasticsearch's parser tolerates MySQL backticks, but ES SQL itself does not.
    if manifest.dialect != "mysql" and "`" in statement:
        transpiled = True
    if transpiled:
        statement = expression.sql(dialect=manifest.dialect)

    if not isinstance(expression, (exp.Select, _SET_OPERATION)) or any(
        isinstance(node, _WRITE_NODES) for node in expression.walk()
    ):
        raise QueryRejected("NOT_READ_ONLY", "Only SELECT queries are allowed; this datasource is read-only.",
                            "Rewrite it as a single SELECT.")
    if expression.args.get("into") or expression.args.get("locks"):
        raise QueryRejected("NOT_READ_ONLY", "SELECT … INTO and locking reads (FOR UPDATE) are not allowed.",
                            "Remove the INTO / FOR UPDATE clause.")
    for function in expression.find_all(exp.Anonymous):
        if str(function.name).upper() in _FORBIDDEN_FUNCTIONS:
            raise QueryRejected("FORBIDDEN_FUNCTION", f"The function {function.name.upper()}() is not allowed.")

    models = _check_names(expression, manifest)

    if manifest.dialect == "mysql" and not expression.args.get("limit"):
        statement = f"{statement}\nLIMIT {max_rows + 1}"
    return GuardedQuery(sql=statement, models=[m.name for m in models], transpiled=transpiled)


def _parse(statement: str, dialect: str) -> tuple[exp.Expression, bool]:
    try:
        parsed = sqlglot.parse(statement, read=dialect)
        transpiled = False
    except ParseError as err:
        other = "elasticsearch" if dialect == "mysql" else "mysql"
        try:
            parsed = sqlglot.parse(statement, read=other)
            transpiled = True
        except ParseError:
            raise QueryRejected(
                "PARSE_ERROR",
                f"The query could not be parsed: {_first_error(err)}",
                "Check the syntax near the position named; write "
                + ("MySQL." if dialect == "mysql" else "Elasticsearch SQL: double-quoted identifiers, no JOINs."),
            ) from err
    statements = [p for p in parsed if p is not None]
    if len(statements) != 1:
        raise QueryRejected("MULTIPLE_STATEMENTS", "Send one statement at a time.")
    return statements[0], transpiled


def _first_error(err: ParseError) -> str:
    errors = getattr(err, "errors", None) or []
    if errors:
        first = errors[0]
        return f"{first.get('description')} (line {first.get('line')}, col {first.get('col')})"
    return str(err).splitlines()[0]


def _suggest(name: str, candidates: list[str]) -> str:
    close = difflib.get_close_matches(name.lower(), [c.lower() for c in candidates], n=3, cutoff=0.6)
    by_lower = {c.lower(): c for c in candidates}
    return ", ".join(by_lower[c] for c in close)


def _check_names(expression: exp.Expression, manifest: Manifest) -> list[ManifestModel]:
    ctes = {cte.alias_or_name.lower() for cte in expression.find_all(exp.CTE)}
    derived = {
        sub.alias_or_name.lower()
        for sub in expression.find_all(exp.Subquery)
        if isinstance(sub.parent, (exp.From, exp.Join)) and sub.alias_or_name
    }
    by_alias: dict[str, ManifestModel] = {}
    models: list[ManifestModel] = []

    for table in expression.find_all(exp.Table):
        name = table.name
        if not name or name.lower() in ctes:
            continue
        model = manifest.model(name)
        if model is None and manifest.dialect != "mysql" and "*" in name:
            matched = [m for m in manifest.models if fnmatch.fnmatch(m.name, name)]
            if matched:
                model = matched[0]
        if model is None:
            available = [m.name for m in manifest.models]
            suggestion = _suggest(name, available)
            raise QueryRejected(
                "UNKNOWN_TABLE",
                f'There is no {"table" if manifest.dialect == "mysql" else "index"} named "{name}".',
                (f"Did you mean {suggestion}? " if suggestion else "")
                + "Use only names from the schema"
                + (f": {', '.join(available[:40])}." if len(available) <= 40 else "; describe tables to find the right one."),
            )
        if manifest.dialect == "mysql" and table.db and table.db.lower() != manifest.database.lower():
            raise QueryRejected("UNKNOWN_TABLE", f'Database "{table.db}" is not this datasource; drop the prefix.')
        by_alias[table.alias_or_name.lower()] = model
        by_alias.setdefault(model.name.lower(), model)
        if model not in models:
            models.append(model)

    aliases = {a.alias.lower() for a in expression.find_all(exp.Alias) if a.alias}
    opaque = bool(ctes or derived)

    for column in expression.find_all(exp.Column):
        if isinstance(column.this, exp.Star):
            continue
        if manifest.dialect == "mysql":
            _check_mysql_column(column, by_alias, models, aliases, opaque, ctes | derived)
        else:
            _check_es_column(column, by_alias, models, aliases)
    return models


def _check_mysql_column(
    column: exp.Column,
    by_alias: dict[str, ManifestModel],
    models: list[ManifestModel],
    aliases: set[str],
    opaque: bool,
    local: set[str],
) -> None:
    name, qualifier = column.name, column.table
    if qualifier:
        model = by_alias.get(qualifier.lower())
        if model is None:
            if qualifier.lower() in local or opaque:
                return
            raise QueryRejected("UNKNOWN_TABLE", f'"{qualifier}" is not a table or alias in this query.',
                                "Qualify columns with a table name or alias from the FROM clause.")
        if not any(c.name.lower() == name.lower() for c in model.columns):
            suggestion = _suggest(name, [c.name for c in model.columns])
            raise QueryRejected(
                "UNKNOWN_COLUMN",
                f'Table "{model.name}" has no column "{name}".',
                (f"Did you mean {suggestion}? " if suggestion else "")
                + f"Its columns: {', '.join(c.name for c in model.columns)}.",
            )
        return
    if name.lower() in aliases or opaque:
        return
    if any(any(c.name.lower() == name.lower() for c in m.columns) for m in models):
        return
    candidates = [c.name for m in models for c in m.columns]
    suggestion = _suggest(name, candidates)
    raise QueryRejected(
        "UNKNOWN_COLUMN",
        f'No table in this query has a column "{name}".',
        (f"Did you mean {suggestion}? " if suggestion else "") + "Check the column names in the schema.",
    )


def _check_es_column(
    column: exp.Column, by_alias: dict[str, ManifestModel], models: list[ManifestModel], aliases: set[str]
) -> None:
    parts = [part.name for part in column.parts]
    path = ".".join(parts)
    if path.lower() in aliases or not models:
        return
    if len(parts) > 1 and parts[0].lower() in by_alias:
        path = ".".join(parts[1:])
    fields = {c.name for m in models for c in m.columns}
    if path in fields:
        return
    # A text field's keyword sub-field: "title.keyword".
    if "." in path and path.rsplit(".", 1)[0] in fields:
        return
    lowered = {f.lower(): f for f in fields}
    exact_case = lowered.get(path.lower())
    suggestion = exact_case or _suggest(path, list(fields))
    raise QueryRejected(
        "UNKNOWN_COLUMN",
        f'No field "{path}" in {", ".join(m.name for m in models)}.',
        (f"Did you mean {suggestion}? Field names are case-sensitive. " if suggestion else "")
        + "Nested fields are dotted (customer.city).",
    )
