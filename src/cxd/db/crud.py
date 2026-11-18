# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Opening a store: SQLite is the default; the others load only when configured."""
from __future__ import annotations

from cxd.core.config import Config

from .base import BaseStore, terms
from .sqlite import SqliteStore

__all__ = ["BaseStore", "SqliteStore", "open_store", "terms"]


def open_store(cfg: Config, dimensions: int | None = None) -> BaseStore:
    if cfg.backend == "sqlite":
        return SqliteStore(cfg.db)
    if cfg.backend == "postgres":
        from .postgres import PostgresStore
        return PostgresStore(cfg.dsn, dimensions)
    if cfg.backend == "qdrant":
        from .qdrant import QdrantStore
        return QdrantStore(cfg.url, cfg.collection, dimensions)
    raise ValueError(f"unknown storage backend '{cfg.backend}'; use sqlite, postgres or qdrant")
