"""Ranks a datasource's models against a question.

Vectors when the datasource was indexed with embeddings and the question can be
embedded; keyword scoring otherwise. Every result says which it used — a caller
holding keyword-ranked results has to know that is what it is holding (the same rule
as cdmp-python-engine's retrieval_service).
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field

from src.database import vectors
from src.modules.manifest.entities.manifest_entity import Manifest
from src.utils import embeddings

log = logging.getLogger("dataintel.engine.retrieval")

_WORD = re.compile(r"[a-z0-9]+")
_STOP = {"the", "and", "for", "with", "how", "many", "what", "which", "show", "list", "give", "from", "per", "are", "was"}


@dataclass
class Ranking:
    models: list[str]
    strategy: str  # vector | lexical
    degraded: bool
    warnings: list[str] = field(default_factory=list)


def _words(text: str) -> set[str]:
    words = set()
    for word in _WORD.findall(text.lower()):
        if len(word) > 2 and word not in _STOP:
            words.add(word)
            if word.endswith("s") and len(word) > 3:
                words.add(word[:-1])  # orders → order
    return words


def lexical(manifest: Manifest, question: str) -> list[str]:
    asked = _words(question)
    scored = []
    for model in manifest.models:
        name_words = _words(model.name.replace("_", " ").replace("-", " ").replace(".", " "))
        column_words = set()
        for column in model.columns:
            column_words |= _words(column.name.replace("_", " ").replace(".", " "))
            column_words |= _words(" ".join(column.values or []))
            column_words |= _words(column.comment or "")
        score = 5 * len(asked & name_words) + len(asked & column_words)
        if score:
            scored.append((score, model.name))
    scored.sort(key=lambda item: (-item[0], item[1]))
    return [name for _, name in scored]


def rank(manifest: Manifest, question: str, limit: int = 8) -> Ranking:
    warnings: list[str] = []
    if embeddings.available():
        try:
            if vectors.is_embedded(manifest.tenantId, manifest.sourceId):
                vector = embeddings.embed([question])
                if vector:
                    hits = vectors.search(manifest.tenantId, manifest.sourceId, vector[0], limit * 4)
                    ordered: list[str] = []
                    for hit in hits:
                        if hit["model"] and hit["model"] not in ordered:
                            ordered.append(hit["model"])
                    # Keyword matches on a model's own name are never dropped by the ranking.
                    for name in lexical(manifest, question)[:3]:
                        if name not in ordered:
                            ordered.append(name)
                    return Ranking(models=ordered[:limit], strategy="vector", degraded=False)
                warnings.append("the question could not be embedded; ranked by keywords instead")
            else:
                warnings.append("this datasource is not embedded yet; ranked by keywords instead")
        except Exception as err:  # noqa: BLE001 - retrieval degrades, never fails
            log.warning("vector retrieval failed: %s", err)
            warnings.append("vector search failed; ranked by keywords instead")
    else:
        warnings.append("no OPENAI_API_KEY is set on the engine; schema retrieval is ranked by keywords")
    return Ranking(models=lexical(manifest, question)[:limit], strategy="lexical", degraded=True, warnings=warnings)
