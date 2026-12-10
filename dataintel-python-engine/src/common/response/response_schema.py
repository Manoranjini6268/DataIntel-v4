"""Response envelope.

Every engine operation answers 200 with `{"ok": true, "data": …}` or
`{"ok": false, "error": {phase, code, message, hint}}`. Errors are values, not
exceptions — the same contract as cdmp-python-engine: a tool whose engine call
throws ends the agent's turn, while one that returns a phase and a hint lets the
agent correct its query and try again.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel

from src.common.exception.errors import (
    CatalogError,
    CompilationError,
    ConnectionFailed,
    CryptoError,
    EngineError,
    QueryFailed,
    QueryRejected,
)

ErrorPhase = Literal["catalog", "credentials", "connect", "compile", "validate", "execute", "internal"]


class EngineErrorBody(BaseModel):
    phase: ErrorPhase
    code: str
    message: str
    hint: str | None = None


class Envelope(BaseModel):
    ok: bool
    data: Any | None = None
    error: EngineErrorBody | None = None


def success(data: Any) -> Envelope:
    return Envelope(ok=True, data=data)


_PHASES: list[tuple[type[EngineError], ErrorPhase]] = [
    (CatalogError, "catalog"),
    (CryptoError, "credentials"),
    (ConnectionFailed, "connect"),
    (CompilationError, "compile"),
    (QueryRejected, "validate"),
    (QueryFailed, "execute"),
]


def failure(err: Exception) -> Envelope:
    if isinstance(err, EngineError):
        phase = next((p for cls, p in _PHASES if isinstance(err, cls)), "internal")
        return Envelope(ok=False, error=EngineErrorBody(phase=phase, code=err.code, message=err.message, hint=err.hint))
    return Envelope(ok=False, error=EngineErrorBody(phase="internal", code="INTERNAL", message=str(err) or type(err).__name__))


def run(operation) -> Envelope:  # noqa: ANN001 - any zero-argument callable
    """Calls `operation` and wraps its result, or its failure, in an envelope."""
    try:
        return success(operation())
    except Exception as err:  # noqa: BLE001 - every failure becomes a readable envelope
        return failure(err)
