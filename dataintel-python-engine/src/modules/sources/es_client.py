"""An Elasticsearch datasource over its REST API, with urllib — no driver, as in
cdmp-python-engine. Queries go to the `_sql` endpoint, which is read-only by design.
"""

from __future__ import annotations

import re

import base64
import json
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request

from src.common.exception.errors import ConnectionFailed, QueryFailed
from src.modules.sources.host_policy import opener
from src.modules.sources.entities import QueryResult, ResultColumn, SourceConfig

#: Indices beyond this are listed by name only.
MAX_DESCRIBED_INDICES = 60
MAX_LISTED_VALUES = 12
MAX_SAMPLED_FIELDS_PER_INDEX = 25
#: ES SQL returns at most this many rows per page.
MAX_FETCH_SIZE = 1000


class EsClient:
    def __init__(self, config: SourceConfig) -> None:
        host = config.host.rstrip("/")
        if not host.startswith(("http://", "https://")):
            host = f"{'https' if config.use_ssl else 'http'}://{host}:{config.port or 9200}"
        self.base = host
        self.config = config
        self._auth = (
            "Basic " + base64.b64encode(f"{config.username}:{config.password or ''}".encode()).decode()
            if config.username
            else None
        )
        self._ssl = ssl._create_unverified_context() if config.use_ssl else None  # noqa: S323 - self-signed dev clusters

    def request(self, method: str, path: str, body: dict | None = None, timeout: float = 30) -> object:
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(f"{self.base}/{path.lstrip('/')}", data=data, method=method)
        req.add_header("Content-Type", "application/json")
        req.add_header("Accept", "application/json")
        if self._auth:
            req.add_header("Authorization", self._auth)
        try:
            with opener(self._ssl).open(req, timeout=timeout) as response:  # noqa: S310
                return json.loads(response.read() or b"null")
        except urllib.error.HTTPError as err:
            payload = err.read().decode("utf-8", "replace")
            try:
                reason = _reason(json.loads(payload))
            except ValueError:
                reason = payload[:500]
            if err.code == 401:
                raise ConnectionFailed("ACCESS_DENIED", "Elasticsearch refused the credentials (401).") from err
            raise QueryFailed(f"ES_{err.code}", reason or str(err)) from err
        except (urllib.error.URLError, TimeoutError, OSError) as err:
            raise ConnectionFailed(
                "UNREACHABLE",
                f"Nothing answered at {self.base}. Check the URL, and that Elasticsearch is running. ({err})",
            ) from err

    # -- connection --------------------------------------------------------- #
    def indices(self) -> list[dict]:
        pattern = urllib.parse.quote(self.config.index_pattern, safe="*,")
        rows = self.request("GET", f"_cat/indices/{pattern}?format=json&expand_wildcards=open") or []
        return sorted(
            (
                {"index": row["index"], "docs": int(row.get("docs.count") or 0)}
                for row in rows  # type: ignore[union-attr]
                if not str(row["index"]).startswith(".")
            ),
            key=lambda row: row["index"],
        )

    def test(self) -> dict:
        info = self.request("GET", "/") or {}
        version = (info.get("version") or {}).get("number", "?")  # type: ignore[union-attr]
        try:
            found = self.indices()
        except QueryFailed:
            found = []
        if not found:
            return {
                "ok": False,
                "serverVersion": f"Elasticsearch {version}",
                "message": f'Connected, but no index matches "{self.config.index_pattern}".',
            }
        return {"ok": True, "serverVersion": f"Elasticsearch {version} · {len(found)} indices"}

    # -- reflection --------------------------------------------------------- #
    def reflect(self) -> dict:
        indices = self.indices()
        described = indices[:MAX_DESCRIBED_INDICES]
        models: list[dict] = []
        if described:
            names = ",".join(urllib.parse.quote(i["index"], safe="") for i in described)
            mappings = self.request("GET", f"{names}/_mapping") or {}
            for item in described:
                properties = ((mappings.get(item["index"]) or {}).get("mappings") or {}).get("properties") or {}  # type: ignore[union-attr]
                columns = flatten(properties)
                self._sample_values(item["index"], columns)
                models.append({"name": item["index"], "kind": "index", "rowEstimate": item["docs"], "columns": columns})
        for item in indices[MAX_DESCRIBED_INDICES:]:
            models.append({"name": item["index"], "kind": "index", "rowEstimate": item["docs"], "columns": []})
        return {"models": models, "relationships": []}

    def _sample_values(self, index: str, columns: list[dict]) -> None:
        keywords = [
            c for c in columns
            if c["type"] == "keyword" and not c["name"].lower().split(".")[-1] in {"id", "uuid", "email", "phone", "name"}
        ][:MAX_SAMPLED_FIELDS_PER_INDEX]  # fmt: skip
        if not keywords:
            return
        aggs = {f"f{i}": {"terms": {"field": c["name"], "size": MAX_LISTED_VALUES + 1}} for i, c in enumerate(keywords)}
        try:
            body = self.request("POST", f"{urllib.parse.quote(index, safe='')}/_search", {"size": 0, "aggs": aggs}, timeout=10)
        except (QueryFailed, ConnectionFailed):
            return
        for i, column in enumerate(keywords):
            buckets = ((body or {}).get("aggregations") or {}).get(f"f{i}", {}).get("buckets", [])  # type: ignore[union-attr]
            if 0 < len(buckets) <= MAX_LISTED_VALUES:
                column["values"] = sorted(str(b["key"]) for b in buckets)

    # -- queries ------------------------------------------------------------ #
    def execute(self, sql: str, max_rows: int, timeout_ms: int) -> QueryResult:
        started = time.monotonic()
        fetch = min(max_rows + 1, MAX_FETCH_SIZE)
        timeout_s = max(1, timeout_ms // 1000)
        body = self.request(
            "POST",
            "_sql?format=json",
            {"query": sql, "fetch_size": fetch, "request_timeout": f"{timeout_s}s", "page_timeout": "30s"},
            timeout=timeout_s + 5,
        ) or {}
        columns = body.get("columns") or []  # type: ignore[union-attr]
        rows = list(body.get("rows") or [])  # type: ignore[union-attr]
        cursor = body.get("cursor")  # type: ignore[union-attr]
        while cursor and len(rows) <= max_rows:
            page = self.request("POST", "_sql?format=json", {"cursor": cursor}, timeout=timeout_s + 5) or {}
            rows.extend(page.get("rows") or [])  # type: ignore[union-attr]
            cursor = page.get("cursor")  # type: ignore[union-attr]
        if cursor:
            try:
                self.request("POST", "_sql/close", {"cursor": cursor}, timeout=5)
            except (QueryFailed, ConnectionFailed):
                pass
        truncated = len(rows) > max_rows or bool(cursor)
        return QueryResult(
            columns=[ResultColumn(name=c["name"], type=es_column_type(c.get("type", ""))) for c in columns],
            rows=[{c["name"]: es_value(values[i]) for i, c in enumerate(columns)} for values in rows[:max_rows]],
            truncated=truncated,
            duration_ms=int((time.monotonic() - started) * 1000),
            sql=sql,
        )


def _reason(payload: dict) -> str:
    error = payload.get("error") if isinstance(payload, dict) else None
    if isinstance(error, dict):
        causes = error.get("root_cause") or []
        if causes and isinstance(causes[0], dict) and causes[0].get("reason"):
            return str(causes[0]["reason"])
        return str(error.get("reason") or error)
    return str(error or payload)


def flatten(properties: dict, prefix: str = "") -> list[dict]:
    """Mapping properties as dotted field names, the way ES SQL addresses them."""
    columns: list[dict] = []
    for name, prop in properties.items():
        path = f"{prefix}.{name}" if prefix else name
        if "properties" in prop:
            columns.extend(flatten(prop["properties"], path))
            continue
        kind = prop.get("type", "object")
        keyword = next((sub for sub, spec in (prop.get("fields") or {}).items() if spec.get("type") == "keyword"), None)
        comment = None
        if kind == "text" and keyword:
            comment = f'full-text; ES SQL uses its "{path}.{keyword}" sub-field for exact match, GROUP BY and ORDER BY'
        elif kind == "text":
            comment = "full-text only: cannot be grouped or sorted; filter with MATCH()"
        columns.append({"name": path, "type": kind, "comment": comment, "values": None})
    return columns


def es_column_type(kind: str) -> str:
    if kind in {"long", "integer", "short", "byte", "double", "float", "half_float", "scaled_float", "unsigned_long"}:
        return "number"
    if kind in {"date", "datetime", "date_nanos"}:
        return "date"
    if kind == "boolean":
        return "boolean"
    if kind in {"keyword", "text", "constant_keyword", "ip", "wildcard"}:
        return "string"
    return "unknown"


_MIDNIGHT_UTC = re.compile(r"^(\d{4}-\d{2}-\d{2})T00:00:00(?:\.0+)?Z$")


def es_value(value):
    """A date bucket at UTC midnight reads as its day, as MySQL returns a DATE."""
    if isinstance(value, str):
        match = _MIDNIGHT_UTC.match(value)
        if match:
            return match.group(1)
    return value
