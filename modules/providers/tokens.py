# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Where tokens issued here are recorded: a file beside the key set, or a PostgreSQL table every replica shares."""
import json
import os
import threading
import time
from functools import lru_cache
from pathlib import Path

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB, insert

from contextgw.providers.read_cache import forget_file, json_file
from contextgw.providers.sql import engine, foreign, rename, uppercase

NAME = "tokens.json"
_writing = threading.Lock()


class FileRegistry:
    """tokens.json: one entry per token, keyed by id; the token itself is never stored, only its hash."""

    def __init__(self, directory: str | Path):
        self.path = Path(directory) / NAME

    def all(self) -> dict[str, dict]:
        return json_file(self.path)

    def _load(self) -> dict[str, dict]:
        """What a write starts from: the file itself, never a kept copy."""
        return json_file(self.path, fresh=True)

    def get(self, jti: str) -> dict | None:
        return self.all().get(jti)

    def _save(self, entries: dict[str, dict]) -> None:
        temporary = self.path.with_suffix(".tmp")
        temporary.write_text(json.dumps(entries, indent=2))
        os.replace(temporary, self.path)  # readers see the old file or the new one, never half of one
        forget_file(self.path)

    def put(self, jti: str, entry: dict) -> None:
        with _writing:
            self._save({**self._load(), jti: entry})

    def update(self, jti: str, **fields) -> dict | None:
        """Change fields of one entry; returns it, or None when no such token was issued here."""
        with _writing:
            entries = self._load()
            if jti not in entries:
                return None
            entries[jti] |= fields
            self._save(entries)
            return entries[jti]

    def by_hash(self, digest: str) -> tuple[str, dict] | None:
        try:
            return _by_hash(str(self.path), self.path.stat().st_mtime_ns).get(digest)
        except FileNotFoundError:
            return None

    def revoked(self, jti: str) -> bool:
        try:
            return jti in _revoked(str(self.path), self.path.stat().st_mtime_ns)
        except FileNotFoundError:
            return False


@lru_cache(maxsize=4)
def _by_hash(path: str, _mtime_ns: int) -> dict[str, tuple[str, dict]]:
    """Cached per file and modification time, so a revocation applies on the very next request."""
    return {entry["hash"]: (jti, entry) for jti, entry in json.loads(Path(path).read_text()).items()
            if entry.get("hash")}


@lru_cache(maxsize=4)
def _revoked(path: str, _mtime_ns: int) -> frozenset[str]:
    return frozenset(jti for jti, entry in json.loads(Path(path).read_text()).items() if entry.get("revoked_at"))


class SqlRegistry:
    """Table TOKENS: every replica sees an issue, a revoke or a use the moment it is written."""

    def __init__(self, dsn: str, file: FileRegistry | None = None):
        self.engine = engine(dsn)
        metadata = sa.MetaData()
        self.table = sa.Table("TOKENS", metadata, sa.Column("JTI", sa.Text, primary_key=True, key="jti"),
                              sa.Column("DIGEST", sa.Text, key="digest"),
                              sa.Column("ENTRY", JSONB, nullable=False, key="entry"),
                              sa.Index("IX_TOKENS_DIGEST", "digest"))
        with self.engine.begin() as conn:  # before 0.5.3 the table was contextgw_tokens
            kept = [("INDEX", "contextgw_tokens_pkey", "tokens_pkey"),
                    ("INDEX", "ix_contextgw_tokens_digest", "ix_tokens_digest")]
            rename(conn, {"contextgw_tokens": ("tokens", kept)})
            uppercase(conn, "tokens")  # before 0.9.4 the table and its columns were lower case
            foreign(conn, metadata)
        metadata.create_all(self.engine)
        if file and file.path.exists():  # tokens issued before the registry moved here keep working
            with self.engine.begin() as conn:
                if not conn.execute(sa.select(sa.func.count()).select_from(self.table)).scalar():
                    for jti, entry in file.all().items():
                        conn.execute(insert(self.table).values(jti=jti, digest=entry.get("hash"), entry=entry))

    def all(self) -> dict[str, dict]:
        with self.engine.connect() as conn:
            return {jti: entry for jti, entry in conn.execute(sa.select(self.table.c.jti, self.table.c.entry))}  # noqa: C416

    def get(self, jti: str) -> dict | None:
        with self.engine.connect() as conn:
            return conn.execute(sa.select(self.table.c.entry).where(self.table.c.jti == jti)).scalar()

    def put(self, jti: str, entry: dict) -> None:
        values = {"jti": jti, "digest": entry.get("hash"), "entry": entry}
        with self.engine.begin() as conn:
            conn.execute(insert(self.table).values(**values).on_conflict_do_update(
                index_elements=[self.table.c.jti],
                set_={self.table.c.digest: values["digest"], self.table.c.entry: entry}))

    def update(self, jti: str, **fields) -> dict | None:
        with self.engine.begin() as conn:
            row = conn.execute(sa.select(self.table.c.entry).where(self.table.c.jti == jti).with_for_update()).first()
            if row is None:
                return None
            entry = row[0] | fields
            conn.execute(sa.update(self.table).where(self.table.c.jti == jti).values(entry=entry))
            return entry

    def by_hash(self, digest: str) -> tuple[str, dict] | None:
        with self.engine.connect() as conn:
            row = conn.execute(sa.select(self.table.c.jti, self.table.c.entry)
                               .where(self.table.c.digest == digest)).first()
        return (row[0], row[1]) if row else None

    def revoked(self, jti: str) -> bool:
        with self.engine.connect() as conn:
            entry = conn.execute(sa.select(self.table.c.entry).where(self.table.c.jti == jti)).scalar()
        return bool(entry and entry.get("revoked_at"))


@lru_cache(maxsize=4)
def sql_registry(dsn: str, directory: str | None) -> SqlRegistry:
    return SqlRegistry(dsn, FileRegistry(directory) if directory else None)


def revoke(registry, jti: str) -> dict | None:
    """Mark a token revoked; returns its entry, or None when no such token was issued here."""
    entry = registry.get(jti)
    return entry if entry is None or entry["revoked_at"] else registry.update(jti, revoked_at=int(time.time()))
