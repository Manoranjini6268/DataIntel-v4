"""The schema as the agent reads it: compact text, whole when it fits, otherwise the
model list plus the models the question is about.
"""

from __future__ import annotations

from src.modules.manifest import manifest_service
from src.modules.manifest.entities.manifest_entity import Manifest, ManifestModel
from src.modules.schema import retrieval_service

#: Characters of schema text one turn carries before it is cut to a slice.
DEFAULT_BUDGET = 24_000


def model_text(model: ManifestModel) -> str:
    unit = "docs" if model.kind == "index" else "rows"
    rows = f" (~{model.rowEstimate:,} {unit})" if model.rowEstimate is not None else ""
    comment = f" -- {model.comment}" if model.comment else ""
    lines = [f"{model.kind} {model.name}{rows}{comment}"]
    for column in model.columns:
        parts = [f"{column.name} {column.type}"]
        if column.primaryKey:
            parts.append("PK")
        if column.references:
            parts.append(f"FK→{column.references}")
        if column.values:
            parts.append("values: " + ", ".join(f'"{v}"' for v in column.values))
        if column.comment:
            parts.append(f"({column.comment})")
        lines.append("  - " + " ".join(parts))
    if not model.columns:
        lines.append("  (columns not loaded — describe it first)")
    return "\n".join(lines)


def _list_line(model: ManifestModel) -> str:
    rows = f", ~{model.rowEstimate:,} rows" if model.rowEstimate is not None else ""
    return f"{model.kind} {model.name} ({len(model.columns)} columns{rows})"


def context(tenant_id: int, source_id: int, question: str = "", budget: int = DEFAULT_BUDGET) -> dict:
    manifest = manifest_service.get_manifest(tenant_id, source_id)
    full = "\n".join(model_text(m) for m in manifest.models)
    base = {"type": manifest.type, "database": manifest.database, "dialect": manifest.dialect, "models": len(manifest.models)}
    if len(full) <= budget:
        return {**base, "text": full, "complete": True, "strategy": "full", "degraded": False, "warnings": []}

    ranking = retrieval_service.rank(manifest, question) if question else None
    parts: list[str] = []
    used = 0
    included: list[str] = []
    for name in ranking.models if ranking else []:
        model = manifest.model(name)
        if not model:
            continue
        text = model_text(model)
        if used + len(text) > budget * 0.7:
            break
        parts.append(text)
        used += len(text)
        included.append(model.name)
    listing = "\n".join(_list_line(m) for m in manifest.models if m.name not in included)
    text = ""
    if parts:
        text += "MOST RELEVANT (full columns):\n" + "\n".join(parts) + "\n\nOTHER MODELS (describe before use):\n"
    text += listing[: max(0, budget - len(text))]
    return {
        **base,
        "text": text,
        "complete": False,
        "included": included,
        "strategy": ranking.strategy if ranking else "list",
        "degraded": ranking.degraded if ranking else False,
        "warnings": ranking.warnings if ranking else [],
    }


def describe(tenant_id: int, source_id: int, models: list[str], search: str | None) -> dict:
    manifest = manifest_service.get_manifest(tenant_id, source_id)
    found: list[ManifestModel] = []
    missing: list[str] = []
    for name in models:
        model = manifest.model(name)
        if model:
            found.append(model)
        else:
            missing.append(name)
    ranking = retrieval_service.rank(manifest, search, limit=6) if search else None
    for name in ranking.models if ranking else []:
        model = manifest.model(name)
        if model and model not in found:
            found.append(model)
    return {
        "text": "\n\n".join(model_text(m) for m in found) or "No model matched.",
        "missing": missing,
        "available": [m.name for m in manifest.models] if missing else None,
        "relationships": _relationships_for(manifest, found),
        "strategy": ranking.strategy if ranking else "named",
        "degraded": ranking.degraded if ranking else False,
        "warnings": ranking.warnings if ranking else [],
    }


def _relationships_for(manifest: Manifest, models: list[ManifestModel]) -> list[str]:
    names = {m.name for m in models}
    return [
        f"{r.fromModel}.{r.fromColumn} → {r.toModel}.{r.toColumn}"
        for r in manifest.relationships
        if r.fromModel in names or r.toModel in names
    ]
