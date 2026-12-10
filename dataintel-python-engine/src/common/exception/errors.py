"""The engine's error types. Each carries a stable code the API and the agent branch on."""

from __future__ import annotations


class EngineError(Exception):
    """Base class: a failure with a code a caller can act on."""

    def __init__(self, code: str, message: str, hint: str | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.hint = hint


class CryptoError(EngineError):
    """A stored secret could not be decrypted with the configured key."""


class CatalogError(EngineError):
    """The datasource does not exist in the catalog, or its row cannot be used."""


class ConnectionFailed(EngineError):
    """The datasource could not be reached or refused the credentials."""


class CompilationError(EngineError):
    """A source could not be reflected into a manifest."""


class QueryRejected(EngineError):
    """The guard refused a query before it reached the source."""


class QueryFailed(EngineError):
    """The source ran the query and returned an error."""
