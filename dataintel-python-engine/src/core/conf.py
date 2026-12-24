"""Engine configuration, read from the environment on every access.

A facade over `os.environ` rather than a snapshot — the same choice
cdmp-python-engine makes — so a test or the reloader that changes a variable is
honoured without re-importing the module. Nothing here is ever supplied by a caller.
"""

from __future__ import annotations

import os
from pathlib import Path

from src.core.path_conf import BASE_PATH, ENV_FILE_PATH


def load_env_file(path: str | os.PathLike[str] | None = None) -> int:
    """Load `KEY=value` lines from `.env`. A variable already set always wins."""
    target = Path(path or os.environ.get("ENGINE_ENV_FILE") or ENV_FILE_PATH)
    try:
        content = target.read_text(encoding="utf-8")
    except OSError:
        return 0
    loaded = 0
    for line in content.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        key, _, value = stripped.partition("=")
        key = key.strip()
        if not key or key in os.environ:
            continue
        os.environ[key] = value.strip().strip("'\"")
        loaded += 1
    return loaded


load_env_file()


def _env(name: str, default: str = "") -> str:
    return (os.environ.get(name) or default).strip()


def _int(name: str, default: int) -> int:
    try:
        return int(_env(name, str(default)))
    except ValueError:
        return default


class Settings:
    def api_key(self) -> str:
        return _env("ENGINE_API_KEY")

    def encryption_key(self) -> str:
        return os.environ.get("PASSWORD_ENCRYPTION_KEY", "")

    def db(self) -> dict:
        return {
            "host": _env("DB_HOST", "localhost"),
            "port": _int("DB_PORT", 3306),
            "database": _env("DB_NAME", "dataintel_v4"),
            "user": _env("DB_USER", "root"),
            "password": os.environ.get("DB_PASSWORD", ""),
        }

    def allow_private_hosts(self) -> bool:
        return _env("ENGINE_ALLOW_PRIVATE_HOSTS").lower() in ("1", "true", "yes")

    def query_max_rows(self) -> int:
        return max(1, _int("ENGINE_QUERY_MAX_ROWS", 1000))

    def query_timeout_ms(self) -> int:
        return max(1000, _int("ENGINE_QUERY_TIMEOUT_MS", 30_000))

    def manifest_ttl_seconds(self) -> int:
        return max(0, _int("ENGINE_MANIFEST_TTL_SECONDS", 600))

    def data_dir(self) -> Path:
        return Path(_env("DATAINTEL_ENGINE_DATA_DIR", str(BASE_PATH / ".dataintel")))

    def lancedb_dir(self) -> Path:
        return Path(_env("DATAINTEL_ENGINE_LANCEDB_DIR", str(self.data_dir() / "lancedb")))

    def semantic_table(self) -> str:
        return _env("DATAINTEL_ENGINE_SEMANTIC_TABLE", "semantic_models")

    def embed_model(self) -> str:
        return _env("DATAINTEL_ENGINE_EMBED_MODEL", "text-embedding-3-small")

    def embed_dim(self) -> int:
        return _int("DATAINTEL_ENGINE_EMBED_DIM", 1536)

    def openai_api_key(self) -> str:
        return _env("OPENAI_API_KEY")

    def openai_base_url(self) -> str:
        return _env("OPENAI_BASE_URL", "https://api.openai.com/v1").rstrip("/")

    def embed_timeout_seconds(self) -> int:
        return _int("DATAINTEL_ENGINE_EMBED_TIMEOUT_SECONDS", 15)

    def embed_batch(self) -> int:
        return max(1, _int("DATAINTEL_ENGINE_EMBED_BATCH", 100))


settings = Settings()
