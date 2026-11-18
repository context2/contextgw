# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""SQLite backend (default): zero setup, one file, FTS5 candidates, numpy vector scan.

Access is enforced in SQL through an indexed grants table before any scoring.
"""
from __future__ import annotations

import json
import math
import sqlite3
import threading
from array import array
from pathlib import Path

from cxd.core.model import Chunk

from .base import BaseStore, Scope, bm25, index_text, terms

SCHEMA = """
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA temp_store = MEMORY;
PRAGMA mmap_size = 268435456;
CREATE TABLE IF NOT EXISTS chunks (
  rid INTEGER PRIMARY KEY, chunk_id TEXT UNIQUE NOT NULL, space_id TEXT NOT NULL,
  document_id TEXT NOT NULL, seq INTEGER NOT NULL, text TEXT NOT NULL, terms TEXT NOT NULL,
  length INTEGER NOT NULL, meta TEXT NOT NULL, acl TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS chunks_doc ON chunks(space_id, document_id, seq);
CREATE TABLE IF NOT EXISTS grants (
  principal TEXT NOT NULL, rid INTEGER NOT NULL, PRIMARY KEY (principal, rid)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS vectors (rid INTEGER PRIMARY KEY, vec BLOB NOT NULL);
CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts5(terms, content='chunks', content_rowid='rid');
CREATE TRIGGER IF NOT EXISTS chunks_ai AFTER INSERT ON chunks BEGIN
  INSERT INTO fts(rowid, terms) VALUES (new.rid, new.terms);
  INSERT OR IGNORE INTO grants SELECT value, new.rid FROM json_each(new.acl);
END;
CREATE TRIGGER IF NOT EXISTS chunks_ad AFTER DELETE ON chunks BEGIN
  INSERT INTO fts(fts, rowid, terms) VALUES ('delete', old.rid, old.terms);
  DELETE FROM grants WHERE rid = old.rid AND principal IN (SELECT value FROM json_each(old.acl));
  DELETE FROM vectors WHERE rid = old.rid;
END;
"""


def _pack(vector: list[float]) -> bytes:
    """Unit-normalised float32 bytes, so a dot product is cosine similarity."""
    norm = math.sqrt(sum(x * x for x in vector)) or 1.0
    return array("f", (x / norm for x in vector)).tobytes()


def _marks(values) -> str:
    return ",".join("?" * len(values))


class SqliteStore(BaseStore):
    def __init__(self, path: str):
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA)
        self.lock = threading.Lock()
        self._stats: dict[tuple, tuple[int, float]] = {}

    # Writes

    def upsert(self, chunks: list[Chunk], vectors: list[list[float]] | None = None) -> None:
        rows = [(c.chunk_id, c.space_id, c.document_id, c.seq, c.text, " ".join(t := terms(index_text(c))), len(t),
                 json.dumps(c.metadata), json.dumps(c.acl.get("read", []))) for c in chunks]
        with self.lock:
            self.db.execute("BEGIN")
            try:
                for key in {(c.space_id, c.document_id) for c in chunks}:
                    self.db.execute("DELETE FROM chunks WHERE space_id=? AND document_id=?", key)
                self.db.executemany("INSERT INTO chunks(chunk_id,space_id,document_id,seq,text,terms,length,meta,acl)"
                                    " VALUES (?,?,?,?,?,?,?,?,?)", rows)
                if vectors is not None:
                    self.db.executemany("INSERT INTO vectors(rid, vec) SELECT rid, ? FROM chunks WHERE chunk_id = ?",
                                        [(_pack(v), c.chunk_id) for c, v in zip(chunks, vectors, strict=True)])
                self.db.execute("COMMIT")
            except BaseException:
                self.db.execute("ROLLBACK")
                raise
            self._stats.clear()

    def delete_document(self, space_id: str, document_id: str) -> int:
        with self.lock:
            self._stats.clear()
            return self.db.execute("DELETE FROM chunks WHERE space_id=? AND document_id=?",
                                   (space_id, document_id)).rowcount

    # Reads: every query below is scoped to what the caller may see

    @staticmethod
    def _where(scope: Scope) -> tuple[str, list]:
        sql, args = [f"c.space_id IN ({_marks(scope.spaces)})"], list(scope.spaces)
        for grants in scope.principals:
            sql.append(f"c.rid IN (SELECT rid FROM grants WHERE principal IN ({_marks(grants)}))")
            args += grants
        if source := scope.filters.get("source"):
            sql.append(f"json_extract(c.meta, '$.source') IN ({_marks(source)})")
            args += source
        if after := scope.filters.get("updated_after"):
            sql.append("json_extract(c.meta, '$.last_updated') > ?")
            args.append(after)
        return " AND ".join(sql), args

    def _corpus(self, where: str, args: list) -> tuple[int, float]:
        key = (where, *args)
        if key not in self._stats:
            n, avgdl = self.db.execute(f"SELECT count(*), avg(length) FROM chunks c WHERE {where}", args).fetchone()
            self._stats[key] = (n, avgdl or 1.0)
        return self._stats[key]

    def _keyword(self, q: list[str], scope: Scope, limit: int) -> list[tuple[Chunk, float]]:
        where, args = self._where(scope)
        with self.lock:
            n, avgdl = self._corpus(where, args)
            rows = self.db.execute(f"SELECT c.* FROM fts JOIN chunks c ON c.rid = fts.rowid "
                                   f"WHERE fts MATCH ? AND {where}",
                                   [" OR ".join(f'"{t}"' for t in q), *args]).fetchall() if n else []
        ranked = bm25(q, [(r, r["chunk_id"], r["terms"], r["length"]) for r in rows], n, avgdl, limit)
        return [(self._chunk(r), s) for r, s in ranked]

    def _semantic(self, vector: list[float], scope: Scope, limit: int) -> list[tuple[Chunk, float]]:
        import numpy as np

        where, args = self._where(scope)
        with self.lock:
            pairs = self.db.execute(f"SELECT c.rid, v.vec FROM vectors v JOIN chunks c ON c.rid = v.rid "
                                    f"WHERE {where}", args).fetchall()
            if not pairs:
                return []
            matrix = np.frombuffer(b"".join(p[1] for p in pairs), dtype=np.float32).reshape(len(pairs), -1)
            query = np.asarray(vector, dtype=np.float32)
            sims = matrix @ (query / (np.linalg.norm(query) or 1.0))
            k = min(limit, len(sims))
            top = np.argpartition(-sims, k - 1)[:k]  # O(n) selection, then sort only the top k
            top = top[np.argsort(-sims[top], kind="stable")]
            rids = [pairs[i][0] for i in top]
            rows = {r["rid"]: r for r in self.db.execute(f"SELECT * FROM chunks WHERE rid IN ({_marks(rids)})", rids)}
        return [(self._chunk(rows[pairs[i][0]]), float(sims[i])) for i in top]

    def chunks(self, spaces, principals, *, document_id=None, chunk_id=None) -> list[Chunk]:
        if not spaces:
            return []
        where, args = self._where(Scope(spaces, principals, {}))
        if document_id is not None:
            where, args = f"{where} AND c.document_id = ?", [*args, document_id]
        if chunk_id is not None:
            where, args = f"{where} AND c.chunk_id = ?", [*args, chunk_id]
        with self.lock:
            rows = self.db.execute(f"SELECT c.* FROM chunks c WHERE {where} "
                                   "ORDER BY c.space_id, c.document_id, c.seq", args).fetchall()
        return [self._chunk(r) for r in rows]

    def doc_hash(self, space_id: str, document_id: str) -> str | None:
        with self.lock:
            row = self.db.execute("SELECT json_extract(meta, '$.content_hash') FROM chunks "
                                  "WHERE space_id=? AND document_id=? AND seq=0", (space_id, document_id)).fetchone()
        return row[0] if row else None

    def documents(self, space_id: str, source: str) -> set[str]:
        with self.lock:
            rows = self.db.execute("SELECT DISTINCT document_id FROM chunks "
                                   "WHERE space_id=? AND json_extract(meta, '$.source')=?", (space_id, source))
            return {r[0] for r in rows}

    def stats(self, space_id: str, principals: list[list[str]]) -> tuple[int, str | None]:
        where, args = self._where(Scope([space_id], principals, {}))
        with self.lock:
            return tuple(self.db.execute(f"SELECT count(DISTINCT c.document_id), "
                                         f"max(json_extract(c.meta, '$.last_updated')) FROM chunks c WHERE {where}",
                                         args).fetchone())

    @staticmethod
    def _chunk(r) -> Chunk:
        return Chunk(r["chunk_id"], r["document_id"], r["space_id"], r["text"], json.loads(r["meta"]),
                     {"read": json.loads(r["acl"])}, r["seq"])
