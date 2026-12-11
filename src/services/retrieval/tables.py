# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Structured data: CSV files in knowledge folders become read-only SQL tables, visible only when the caller may read
their document. Queries run in a throwaway in-memory database that permits SELECT and nothing else."""

import csv
import re
import sqlite3
import time
from functools import lru_cache
from pathlib import Path
from urllib.parse import quote, unquote

from contextgw.core.config import Config
from contextgw.core.model import ContextgwError
from contextgw.db.crud import BaseStore

READ_ONLY = {sqlite3.SQLITE_SELECT, sqlite3.SQLITE_READ, sqlite3.SQLITE_FUNCTION}
QUERY_SECONDS = 2.0  # a query running longer is aborted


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
    if not rows:
        return [], []
    header = rows[0]
    complete = [row for row in rows[1:] if len(row) == len(header)]  # ragged rows cannot be inserted
    return header, [[_value(v) for v in row] for row in complete]


def _quote(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


class Tables:
    def __init__(self, cfg: Config, store: BaseStore):
        self.cfg = cfg
        self.store = store
        self.pushed = Path(cfg.audit).parent / "tables"  # CSVs pushed with ingest, one folder per space

    def keep(self, space_id: str, document_id: str, csv_text: str | None) -> None:
        """Keep a pushed CSV as a table, or drop it when the document is no longer one."""
        path = self.pushed / space_id / f"{quote(document_id, safe='')}.csv"
        if csv_text is None:
            path.unlink(missing_ok=True)
            return
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(csv_text)

    def visible(self, spaces: list[str], principals: list[list[str]]) -> dict[str, tuple[str, str, Path]]:
        """Table name -> (space, document, file), for each CSV file or pushed CSV whose document the caller may read."""
        found = {}
        for sid in spaces:
            root = self.cfg.spaces[sid].path
            files = [(f.relative_to(root).with_suffix("").as_posix(), f)
                     for f in sorted(Path(root).glob("**/*.csv"))] if root else []
            files += [(unquote(f.stem), f) for f in sorted((self.pushed / sid).glob("*.csv"))]  # pushed with ingest
            for doc_id, f in files:
                if self.store.chunks([sid], principals, document_id=doc_id):
                    found[table_name(sid, doc_id)] = (sid, doc_id, f)
        return found

    @staticmethod
    def schema(tables: dict) -> list[dict]:
        out = []
        for name, (sid, doc_id, path) in tables.items():
            with path.open(newline="") as f:
                rows = csv.reader(f)
                header = next(rows, [])
                sample = next(rows, [])
            columns = [{"name": h, "example": s} for h, s in zip(header, sample, strict=False)]
            out.append({"table": name, "space_id": sid, "document_id": doc_id, "columns": columns})
        return out

    @staticmethod
    def query(tables: dict, sql: str, max_rows: int = 200) -> dict:
        db = sqlite3.connect(":memory:")
        for name, (_, _, path) in tables.items():
            header, rows = _load(path, path.stat().st_mtime)
            if not header:
                continue
            columns = ", ".join(map(_quote, header))
            placeholders = ", ".join("?" * len(header))
            db.execute(f"CREATE TABLE {_quote(name)} ({columns})")
            db.executemany(f"INSERT INTO {_quote(name)} VALUES ({placeholders})", rows)

        def read_only(action: int, *_) -> int:
            return sqlite3.SQLITE_OK if action in READ_ONLY else sqlite3.SQLITE_DENY

        deadline = time.monotonic() + QUERY_SECONDS

        def too_slow() -> int:  # a non-zero answer aborts the query
            return int(time.monotonic() > deadline)

        db.set_authorizer(read_only)
        db.set_progress_handler(too_slow, 10_000)
        try:
            cursor = db.execute(sql)
            rows = cursor.fetchmany(max_rows + 1)
        except (sqlite3.Error, sqlite3.Warning) as e:
            raise ContextgwError("invalid_request", f"query failed: {e}") from None
        finally:
            db.close()
        sources = []  # the tables the query names, for citations and the audit record
        for name, (sid, doc_id, _) in tables.items():
            if re.search(rf"\b{name}\b", sql, re.IGNORECASE):
                sources.append({"space_id": sid, "document_id": doc_id, "table": name})
        columns = [column[0] for column in cursor.description or []]
        return {"columns": columns, "rows": [list(row) for row in rows[:max_rows]],
                "truncated": len(rows) > max_rows, "sources": sources}
