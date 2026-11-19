# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Opening a store: SQLite is the default; the others load only when configured."""

from cx.core.config import Config
from cx.providers.sql import SqliteStore

from .models import BaseStore, terms

__all__ = ["BaseStore", "SqliteStore", "open_store", "terms"]


def open_store(cfg: Config, dimensions: int | None = None) -> BaseStore:
    if cfg.backend == "sqlite":
        return SqliteStore(cfg.db)
    if cfg.backend == "postgres":
        from cx.providers.sql import PostgresStore
        return PostgresStore(cfg.dsn, dimensions)
    if cfg.backend == "qdrant":
        from cx.providers.qdrant import QdrantStore
        return QdrantStore(cfg.url, cfg.collection, dimensions)
    raise ValueError(f"unknown storage backend '{cfg.backend}'; use sqlite, postgres or qdrant")
