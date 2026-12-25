# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""People who signed in, and one-time links: JSON files beside the key set, or PostgreSQL tables for replicas."""
import hashlib
import json
import os
import threading
from functools import lru_cache
from pathlib import Path

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB, insert

from contextgw.core.config import Config
from contextgw.providers.read_cache import forget_file, json_file
from contextgw.providers.sql import engine, foreign, uppercase

_writing = threading.Lock()


def user_id(issuer: str, subject: str) -> str:
    """A person's key: the provider and its stable subject, never an email address."""
    return "u_" + hashlib.sha256(f"{issuer}\0{subject}".encode()).hexdigest()[:24]


class FileTable:
    """One JSON file of entries by key. Right for one gateway; with several replicas use the PostgreSQL tables."""

    def __init__(self, path: str | Path):
        self.path = Path(path)

    def all(self) -> dict[str, dict]:
        return json_file(self.path)

    def _load(self) -> dict[str, dict]:
        """What a write starts from: the file itself, never a kept copy."""
        return json_file(self.path, fresh=True)

    def _save(self, entries: dict[str, dict]) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self.path.with_suffix(".tmp")
        temporary.write_text(json.dumps(entries, indent=2))
        os.replace(temporary, self.path)
        forget_file(self.path)

    def get(self, key: str) -> dict | None:
        return self.all().get(key)

    def put(self, key: str, entry: dict) -> None:
        with _writing:
            self._save({**self._load(), key: entry})

    def update(self, key: str, **fields) -> dict | None:
        with _writing:
            entries = self._load()
            if key not in entries:
                return None
            entries[key] |= fields
            self._save(entries)
            return entries[key]

    def put_if_absent(self, key: str, entry: dict) -> bool:
        """Add an entry unless the key is taken: whether this was the first time."""
        with _writing:
            entries = self._load()
            if key in entries:
                return False
            self._save({**entries, key: entry})
            return True

    def take(self, key: str) -> dict | None:
        """Remove an entry and return it: the one chance to use a single-use item."""
        with _writing:
            entries = self._load()
            found = entries.pop(key, None)
            if found is not None:
                self._save(entries)
            return found


class SqlTable:
    """A table of entries by key; a single-use item goes with one DELETE ... RETURNING, so no two replicas share it."""

    def __init__(self, dsn: str, name: str):
        self.engine = engine(dsn)
        metadata = sa.MetaData()
        self.table = sa.Table(name.upper(), metadata, sa.Column("ENTRY_KEY", sa.Text, primary_key=True, key="key"),
                              sa.Column("ENTRY", JSONB, nullable=False, key="entry"))
        with self.engine.begin() as conn:
            uppercase(conn, name)  # before 0.9.4 the table and its columns were lower case
            foreign(conn, metadata)
        metadata.create_all(self.engine)

    def all(self) -> dict[str, dict]:
        with self.engine.connect() as conn:
            return {row[0]: row[1] for row in conn.execute(sa.select(self.table.c.key, self.table.c.entry))}

    def get(self, key: str) -> dict | None:
        with self.engine.connect() as conn:
            return conn.execute(sa.select(self.table.c.entry).where(self.table.c.key == key)).scalar()

    def put(self, key: str, entry: dict) -> None:
        with self.engine.begin() as conn:
            conn.execute(insert(self.table).values(key=key, entry=entry).on_conflict_do_update(
                index_elements=[self.table.c.key], set_={self.table.c.entry: entry}))

    def update(self, key: str, **fields) -> dict | None:
        with self.engine.begin() as conn:
            row = conn.execute(sa.select(self.table.c.entry).where(self.table.c.key == key).with_for_update()).first()
            if row is None:
                return None
            entry = row[0] | fields
            conn.execute(sa.update(self.table).where(self.table.c.key == key).values(entry=entry))
            return entry

    def put_if_absent(self, key: str, entry: dict) -> bool:
        with self.engine.begin() as conn:
            return conn.execute(insert(self.table).values(key=key, entry=entry).on_conflict_do_nothing(
                index_elements=[self.table.c.key]).returning(self.table.c.key)).first() is not None

    def take(self, key: str) -> dict | None:
        with self.engine.begin() as conn:
            return conn.execute(sa.delete(self.table).where(self.table.c.key == key)
                                .returning(self.table.c.entry)).scalar()


@lru_cache(maxsize=8)
def _sql(dsn: str, name: str) -> SqlTable:
    return SqlTable(dsn, name)


def table(cfg: Config, name: str):
    """`users` or `console_links`: in PostgreSQL when the token registry is, else a file beside the key set."""
    if cfg.token_registry == "postgres" and cfg.dsn:
        return _sql(cfg.dsn, name)
    local = cfg.jwks not in (None, "auto") and "://" not in cfg.jwks
    where = Path(cfg.jwks).parent if local else Path(cfg.audit).parent
    return FileTable(where / f"{name}.json")
