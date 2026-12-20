# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Opening the store: PostgreSQL holds content, grants, versions and, with pgvector, the vectors."""

from contextgw.core.config import Config

from .models import BaseStore, terms

__all__ = ["BaseStore", "open_store", "terms"]


def open_store(cfg: Config, dimensions: int | None = None, replace_mismatch: bool = False) -> BaseStore:
    """PostgreSQL with pgvector, sized for the embedder; `replace_mismatch` rebuilds vectors of another size."""
    if (cfg.dsn or "").startswith("memory://"):  # an in-process store for tests, with no services
        from contextgw.providers.memory_store import memory_store
        return memory_store(cfg.dsn)
    if not cfg.dsn:
        raise ValueError("set DB_DSN: the store needs PostgreSQL with pgvector")
    from contextgw.providers.sql import PostgresStore
    return PostgresStore(cfg.dsn, dimensions, replace_mismatch)
