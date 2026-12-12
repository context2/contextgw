# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Opening the store: PostgreSQL holds content, grants and versions; Qdrant holds the vectors."""

from contextgw.core.config import Config

from .models import BaseStore, terms

__all__ = ["BaseStore", "open_store", "terms"]


def open_store(cfg: Config, dimensions: int | None = None, replace_mismatch: bool = False) -> BaseStore:
    """PostgreSQL and Qdrant. With `replace_mismatch`."""
    if (cfg.dsn or "").startswith("memory://"):  # an in-process store for tests, with no services
        from contextgw.providers.memory_store import memory_store
        return memory_store(cfg.dsn)
    missing = [name for name, value in (("DB_DSN", cfg.dsn), ("QDRANT_URL", cfg.qdrant_url)) if not value]
    if missing:
        raise ValueError(f"set {' and '.join(missing)}: the store needs PostgreSQL and Qdrant")
    from contextgw.providers.qdrant import QdrantIndex
    from contextgw.providers.sql import PostgresStore
    index = QdrantIndex(cfg.qdrant_url, cfg.qdrant_collection, dimensions, cfg.qdrant_api_key, replace_mismatch)
    return PostgresStore(cfg.dsn, index)
