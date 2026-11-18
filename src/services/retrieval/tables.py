# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Structured data: CSV files in knowledge folders become read-only SQL tables, visible only when the caller may read
their document. Queries run in a throwaway in-memory database that permits SELECT and nothing else."""

import csv
import re
import sqlite3
import time
from functools import lru_cache
from pathlib import Path

from cxd.core.config import Config
from cxd.core.model import CXError
from cxd.db.crud import BaseStore

READ_ONLY = {sqlite3.SQLITE_SELECT, sqlite3.SQLITE_READ, sqlite3.SQLITE_FUNCTION}


def table_name(space_id: str, document_id: str) -> str:
    return re.sub(r"\W+", "_", f"{space_id}__{document_id}").lower()


def _value(v: str):
    for cast in (int, float):
        try:
            return cast(v)
        except ValueError:
            pass
    return v


@lru_cache(maxsize=64)
def _load(path: Path, mtime: float) -> tuple[list[str], list[list]]:
    """A CSV file's header and typed rows, parsed once per version (modification time) of the file."""
    with path.open(newline="") as f:
        rows = list(csv.reader(f))
    header = rows[0] if rows else []
    return header, [[_value(v) for v in r] for r in rows[1:] if len(r) == len(header)]


def _quote(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


class Tables:
    def __init__(self, cfg: Config, store: BaseStore):
        self.cfg, self.store = cfg, store

    def visible(self, spaces: list[str], principals: list[list[str]]) -> dict[str, tuple[str, str, Path]]:
        found = {}
        for sid in spaces:
            if root := self.cfg.spaces[sid].path:
                for f in sorted(Path(root).glob("**/*.csv")):
                    doc_id = f.relative_to(root).with_suffix("").as_posix()
                    if self.store.chunks([sid], principals, document_id=doc_id):
                        found[table_name(sid, doc_id)] = (sid, doc_id, f)
        return found

    @staticmethod
    def schema(tables: dict) -> list[dict]:
        out = []
        for name, (sid, doc_id, path) in tables.items():
            with path.open(newline="") as f:
                rows = csv.reader(f)
                header, sample = next(rows, []), next(rows, [])
            out.append({"table": name, "space_id": sid, "document_id": doc_id,
                        "columns": [{"name": h, "example": s} for h, s in zip(header, sample, strict=False)]})
        return out

    @staticmethod
    def query(tables: dict, sql: str, max_rows: int = 200, timeout: float = 2.0) -> dict:
        db = sqlite3.connect(":memory:")
        for name, (_, _, path) in tables.items():
            header, rows = _load(path, path.stat().st_mtime)
            if header:
                db.execute(f"CREATE TABLE {_quote(name)} ({', '.join(map(_quote, header))})")
                db.executemany(f"INSERT INTO {_quote(name)} VALUES ({', '.join('?' * len(header))})", rows)
        db.set_authorizer(lambda action, *_: sqlite3.SQLITE_OK if action in READ_ONLY else sqlite3.SQLITE_DENY)
        deadline = time.monotonic() + timeout
        db.set_progress_handler(lambda: int(time.monotonic() > deadline), 10_000)
        try:
            cursor = db.execute(sql)
            rows = cursor.fetchmany(max_rows + 1)
        except (sqlite3.Error, sqlite3.Warning) as e:
            raise CXError("invalid_request", f"query failed: {e}") from None
        finally:
            db.close()
        used = [{"space_id": sid, "document_id": doc_id, "table": name}
                for name, (sid, doc_id, _) in tables.items() if re.search(rf"\b{name}\b", sql, re.I)]
        return {"columns": [c[0] for c in cursor.description or []], "rows": [list(r) for r in rows[:max_rows]],
                "truncated": len(rows) > max_rows, "sources": used}
