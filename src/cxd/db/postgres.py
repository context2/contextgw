# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""PostgreSQL backend (optional `postgres` extra): full-text candidates, pgvector search.

Grants live in an indexed text[] column; every query filters on it before scoring.
"""
from __future__ import annotations

import threading

from cxd.core.model import Chunk

from .base import BaseStore, Scope, bm25, index_text, terms

SCHEMA = """
CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE IF NOT EXISTS cx_chunks (
  chunk_id TEXT PRIMARY KEY, space_id TEXT NOT NULL, document_id TEXT NOT NULL, seq INT NOT NULL,
  text TEXT NOT NULL, terms TEXT NOT NULL, length INT NOT NULL, meta JSONB NOT NULL, acl TEXT[] NOT NULL,
  embedding vector, tsv tsvector GENERATED ALWAYS AS (to_tsvector('simple', terms)) STORED);
CREATE INDEX IF NOT EXISTS cx_chunks_doc ON cx_chunks (space_id, document_id, seq);
CREATE INDEX IF NOT EXISTS cx_chunks_acl ON cx_chunks USING GIN (acl);
CREATE INDEX IF NOT EXISTS cx_chunks_tsv ON cx_chunks USING GIN (tsv);
"""
COLUMNS = "chunk_id, space_id, document_id, seq, text, meta, acl"


def _vec(v: list[float]) -> str:
    return "[" + ",".join(map(str, v)) + "]"


class PostgresStore(BaseStore):
    def __init__(self, dsn: str, dimensions: int | None = None):
        import psycopg
        from psycopg.rows import dict_row

        self.db = psycopg.connect(dsn, autocommit=True, row_factory=dict_row)
        self.db.execute(SCHEMA)
        self.lock = threading.Lock()
        if dimensions:
            self._index(int(dimensions))

    def _index(self, dimensions: int) -> None:
        """Typed column + HNSW index; iterative scans keep filtered (ACL-scoped) searches at full recall."""
        import psycopg

        try:
            self.db.execute(f"ALTER TABLE cx_chunks ALTER COLUMN embedding TYPE vector({dimensions})")
        except psycopg.errors.DataException:  # vectors from a previous model: re-embedded on the next sync
            self.db.execute("DROP INDEX IF EXISTS cx_chunks_hnsw")
            self.db.execute("UPDATE cx_chunks SET embedding = NULL")
            self.db.execute(f"ALTER TABLE cx_chunks ALTER COLUMN embedding TYPE vector({dimensions})")
        self.db.execute("CREATE INDEX IF NOT EXISTS cx_chunks_hnsw ON cx_chunks "
                        "USING hnsw (embedding vector_cosine_ops)")
        self.db.execute("SET hnsw.iterative_scan = strict_order")

    @staticmethod
    def _where(scope: Scope) -> tuple[str, list]:
        sql, args = ["space_id = ANY(%s)"], [scope.spaces]
        for grants in scope.principals:
            sql.append("acl && %s::text[]")
            args.append(grants)
        if source := scope.filters.get("source"):
            sql.append("meta->>'source' = ANY(%s)")
            args.append(source)
        if after := scope.filters.get("updated_after"):
            sql.append("meta->>'last_updated' > %s")
            args.append(after)
        return " AND ".join(sql), args

    def _rows(self, sql: str, args: list) -> list[dict]:
        with self.lock:
            return self.db.execute(sql, args).fetchall()

    def upsert(self, chunks: list[Chunk], vectors: list[list[float]] | None = None) -> None:
        from psycopg.types.json import Jsonb

        rows = [(c.chunk_id, c.space_id, c.document_id, c.seq, c.text, " ".join(t := terms(index_text(c))), len(t),
                 Jsonb(c.metadata), c.acl.get("read", []), _vec(v) if v else None)
                for c, v in zip(chunks, vectors or [None] * len(chunks), strict=True)]
        with self.lock, self.db.transaction(), self.db.cursor() as cur:
            for key in {(c.space_id, c.document_id) for c in chunks}:
                cur.execute("DELETE FROM cx_chunks WHERE space_id = %s AND document_id = %s", key)
            cur.executemany("INSERT INTO cx_chunks (chunk_id, space_id, document_id, seq, text, terms, length, "
                            "meta, acl, embedding) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s::vector)", rows)

    def delete_document(self, space_id: str, document_id: str) -> int:
        with self.lock:
            return self.db.execute("DELETE FROM cx_chunks WHERE space_id = %s AND document_id = %s",
                                   (space_id, document_id)).rowcount

    def _keyword(self, q: list[str], scope: Scope, limit: int) -> list[tuple[Chunk, float]]:
        where, args = self._where(scope)
        corpus = self._rows(f"SELECT count(*) AS n, avg(length) AS avgdl FROM cx_chunks WHERE {where}", args)[0]
        if not corpus["n"]:
            return []
        rows = self._rows(f"SELECT {COLUMNS}, terms, length FROM cx_chunks "
                          f"WHERE tsv @@ to_tsquery('simple', %s) AND {where}", [" | ".join(q), *args])
        ranked = bm25(q, [(r, r["chunk_id"], r["terms"], r["length"]) for r in rows],
                      corpus["n"], float(corpus["avgdl"]), limit)
        return [(self._chunk(r), s) for r, s in ranked]

    def _semantic(self, vector: list[float], scope: Scope, limit: int) -> list[tuple[Chunk, float]]:
        where, args = self._where(scope)
        rows = self._rows(f"SELECT {COLUMNS}, 1 - (embedding <=> %s::vector) AS score FROM cx_chunks "
                          f"WHERE embedding IS NOT NULL AND {where} ORDER BY embedding <=> %s::vector LIMIT %s",
                          [_vec(vector), *args, _vec(vector), limit])
        return [(self._chunk(r), float(r["score"])) for r in rows]

    def chunks(self, spaces, principals, *, document_id=None, chunk_id=None) -> list[Chunk]:
        if not spaces:
            return []
        where, args = self._where(Scope(spaces, principals, {}))
        for column, value in (("document_id", document_id), ("chunk_id", chunk_id)):
            if value is not None:
                where, args = f"{where} AND {column} = %s", [*args, value]
        return [self._chunk(r) for r in self._rows(
            f"SELECT {COLUMNS} FROM cx_chunks WHERE {where} ORDER BY space_id, document_id, seq", args)]

    def doc_hash(self, space_id: str, document_id: str) -> str | None:
        rows = self._rows("SELECT meta->>'content_hash' AS h FROM cx_chunks "
                          "WHERE space_id = %s AND document_id = %s AND seq = 0", [space_id, document_id])
        return rows[0]["h"] if rows else None

    def documents(self, space_id: str, source: str) -> set[str]:
        rows = self._rows("SELECT DISTINCT document_id FROM cx_chunks WHERE space_id = %s AND meta->>'source' = %s",
                          [space_id, source])
        return {r["document_id"] for r in rows}

    def stats(self, space_id: str, principals: list[list[str]]) -> tuple[int, str | None]:
        where, args = self._where(Scope([space_id], principals, {}))
        r = self._rows(f"SELECT count(DISTINCT document_id) AS n, max(meta->>'last_updated') AS ts "
                       f"FROM cx_chunks WHERE {where}", args)[0]
        return r["n"], r["ts"]

    @staticmethod
    def _chunk(r: dict) -> Chunk:
        return Chunk(r["chunk_id"], r["document_id"], r["space_id"], r["text"], r["meta"], {"read": r["acl"]}, r["seq"])
