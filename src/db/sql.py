# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""SQL backends on SQLAlchemy Core: SQLite (default; one file, FTS5 and a numpy vector scan) and PostgreSQL (`postgres`
extra; tsvector and pgvector with HNSW). Grants sit in an indexed table that every read filters on before scoring."""
import math
import threading
from array import array
from pathlib import Path

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR

from cxd.core.model import Chunk

from .models import BaseStore, Scope, bm25, index_text, terms

FTS = sa.table("cxd_fts", sa.column("rowid"), sa.column("terms"))  # SQLite only: an FTS5 table keyed by chunk rid


def _pack(vector: list[float]) -> bytes:
    """Unit-normalised float32 bytes, so a dot product is cosine similarity."""
    norm = math.sqrt(sum(x * x for x in vector)) or 1.0
    return array("f", (x / norm for x in vector)).tobytes()


class SqlStore(BaseStore):
    def __init__(self, url: str, dimensions: int | None = None):
        self.pg, self.lock, md = url.startswith("postgresql"), threading.Lock(), sa.MetaData()
        self.engine = sa.create_engine(url, connect_args={} if self.pg else {"check_same_thread": False, "timeout": 30})
        doc, pg = sa.JSON().with_variant(JSONB(), "postgresql"), self.pg
        fulltext = [sa.Column("tsv", TSVECTOR, sa.Computed("to_tsvector('simple', terms)", persisted=True)),
                    sa.Index("cxd_chunks_tsv", "tsv", postgresql_using="gin")] if pg else []
        self.t = sa.Table(
            "cxd_chunks", md, sa.Column("rid", sa.Integer, primary_key=True), *(
                sa.Column(name, kind, nullable=False) for name, kind in (
                    ("chunk_id", sa.Text), ("space_id", sa.Text), ("document_id", sa.Text), ("seq", sa.Integer),
                    ("text", sa.Text), ("terms", sa.Text), ("length", sa.Integer), ("meta", doc), ("acl", doc))),
            sa.UniqueConstraint("space_id", "chunk_id"), sa.Index("cxd_chunks_doc", "space_id", "document_id", "seq"),
            *fulltext)
        self.g = sa.Table("cxd_grants", md, sa.Column("principal", sa.Text, primary_key=True),
                          sa.Column("rid", sa.Integer, primary_key=True, index=True))
        if pg and dimensions:  # one vector table per dimension, so a new embedding model starts clean
            from pgvector.sqlalchemy import Vector
            self.v = sa.Table(f"cxd_vectors_{dimensions}", md, sa.Column("rid", sa.Integer, primary_key=True),
                              sa.Column("vec", Vector(dimensions), nullable=False),
                              sa.Index(f"cxd_vectors_{dimensions}_hnsw", "vec", postgresql_using="hnsw",
                                       postgresql_ops={"vec": "vector_cosine_ops"}))
        else:
            self.v = sa.Table("cxd_vectors", md, sa.Column("rid", sa.Integer, primary_key=True),
                              sa.Column("vec", sa.LargeBinary, nullable=False))
        with self.engine.begin() as cx:
            cx.exec_driver_sql("CREATE EXTENSION IF NOT EXISTS vector" if pg else "PRAGMA journal_mode = WAL")
            if not pg:
                cx.exec_driver_sql("CREATE VIRTUAL TABLE IF NOT EXISTS cxd_fts USING fts5(terms)")
        md.create_all(self.engine)
        if pg:
            @sa.event.listens_for(self.engine, "connect")
            def full_recall(dbapi, _) -> None:  # iterative HNSW scans keep ACL-filtered searches at full recall
                with dbapi.cursor() as cur:
                    cur.execute("SET hnsw.iterative_scan = strict_order")
                dbapi.commit()

    def _where(self, scope: Scope) -> list:
        t, g = self.t, self.g
        where = [t.c.space_id.in_(scope.spaces),
                 *(t.c.rid.in_(sa.select(g.c.rid).where(g.c.principal.in_(grants))) for grants in scope.principals)]
        if source := scope.filters.get("source"):
            where.append(t.c.meta["source"].as_string().in_(source))
        if after := scope.filters.get("updated_after"):
            where.append(t.c.meta["last_updated"].as_string() > after)
        return where

    def _rows(self, query) -> list:
        with self.lock, self.engine.connect() as cx:
            return list(cx.execute(query).mappings())

    # Writes

    def _upsert(self, chunks: list[Chunk], vectors: list[list[float]] | None = None) -> None:
        t = self.t
        with self.lock, self.engine.begin() as cx:
            for space, document in {(c.space_id, c.document_id) for c in chunks}:
                self._remove(cx, (t.c.space_id == space) & (t.c.document_id == document))
            for c, v in zip(chunks, vectors or [None] * len(chunks), strict=True):
                words, grants = terms(index_text(c)), list(dict.fromkeys(c.acl.get("read", [])))
                rid = cx.execute(sa.insert(t).returning(t.c.rid).values(
                    chunk_id=c.chunk_id, space_id=c.space_id, document_id=c.document_id, seq=c.seq, text=c.text,
                    terms=" ".join(words), length=len(words), meta=c.metadata, acl=grants)).scalar_one()
                if grants:
                    cx.execute(sa.insert(self.g), [{"principal": p, "rid": rid} for p in grants])
                if v is not None:
                    cx.execute(sa.insert(self.v).values(rid=rid, vec=v if self.pg else _pack(v)))
                if not self.pg:
                    cx.execute(sa.insert(FTS).values(rowid=rid, terms=" ".join(words)))

    def _remove(self, cx, where) -> int:
        rids = cx.execute(sa.select(self.t.c.rid).where(where)).scalars().all()
        for table in (self.g, self.v, self.t) + ((FTS,) if not self.pg else ()):
            cx.execute(sa.delete(table).where((table.c.rowid if table is FTS else table.c.rid).in_(rids)))
        return len(rids)

    def _delete(self, space_id: str, document_id: str | None = None) -> int:
        t = self.t
        with self.lock, self.engine.begin() as cx:
            return self._remove(cx, (t.c.space_id == space_id) & (t.c.document_id == document_id
                                                                    if document_id is not None else sa.true()))

    def _copy(self, src: str, dst: str) -> None:
        """Copy a space's chunks, grants, vectors and full-text rows under a new space id, inside the database."""
        t, old = self.t, self.t.alias("old")
        cols = [c for c in t.c if c.name not in ("rid", "space_id", "tsv")]
        with self.lock, self.engine.begin() as cx:
            cx.execute(sa.insert(t).from_select([c.name for c in cols] + ["space_id"],
                                                sa.select(*cols, sa.literal(dst)).where(t.c.space_id == src)))
            pairs = (sa.select(old.c.rid.label("old"), t.c.rid.label("new"))
                     .join(old, (old.c.chunk_id == t.c.chunk_id) & (old.c.space_id == src))
                     .where(t.c.space_id == dst).subquery())
            for table in (self.g, self.v):
                rest = [c for c in table.c if c.name != "rid"]
                cx.execute(sa.insert(table).from_select([c.name for c in rest] + ["rid"], sa.select(
                    *rest, pairs.c.new).join(pairs, table.c.rid == pairs.c.old)))
            if not self.pg:
                cx.execute(sa.insert(FTS).from_select(["rowid", "terms"],
                                                      sa.select(t.c.rid, t.c.terms).where(t.c.space_id == dst)))

    # Reads: every query below is scoped to what the caller may see

    def _keyword(self, q: list[str], scope: Scope, limit: int) -> list[tuple[Chunk, float]]:
        t, where = self.t, self._where(scope)
        corpus = self._rows(sa.select(sa.func.count().label("n"), sa.func.avg(t.c.length).label("avgdl"))
                            .where(*where))[0]
        if not corpus["n"]:
            return []
        if self.pg:
            match = t.c.tsv.op("@@")(sa.func.to_tsquery("simple", " | ".join(q)))
        else:
            match = t.c.rid.in_(sa.select(FTS.c.rowid).where(FTS.c.terms.op("MATCH")(" OR ".join(f'"{w}"' for w in q))))
        rows = self._rows(sa.select(t).where(match, *where))
        ranked = bm25(q, [(r, r["chunk_id"], r["terms"], r["length"]) for r in rows], corpus["n"],
                      float(corpus["avgdl"] or 1.0), limit)
        return [(self._chunk(r), s) for r, s in ranked]

    def _semantic(self, vector: list[float], scope: Scope, limit: int) -> list[tuple[Chunk, float]]:
        t, v = self.t, self.v
        if self.pg:
            distance = v.c.vec.cosine_distance(vector)
            rows = self._rows(sa.select(t, (1 - distance).label("score")).join(v, v.c.rid == t.c.rid)
                              .where(*self._where(scope)).order_by(distance).limit(limit))
            return [(self._chunk(r), float(r["score"])) for r in rows]
        import numpy as np

        rows = self._rows(sa.select(t, v.c.vec).join(v, v.c.rid == t.c.rid).where(*self._where(scope)))
        if not rows:
            return []
        matrix = np.frombuffer(b"".join(r["vec"] for r in rows), dtype=np.float32).reshape(len(rows), -1)
        query = np.asarray(vector, dtype=np.float32)
        sims = matrix @ (query / (np.linalg.norm(query) or 1.0))
        k = min(limit, len(sims))
        top = np.argpartition(-sims, k - 1)[:k]  # O(n) selection, then sort only the top k
        return [(self._chunk(rows[i]), float(sims[i])) for i in top[np.argsort(-sims[top], kind="stable")]]

    def _chunks(self, spaces, principals, document_id=None, chunk_id=None) -> list[Chunk]:
        t = self.t
        exact = ((t.c.document_id, document_id), (t.c.chunk_id, chunk_id))
        where = self._where(Scope(spaces, principals, {})) + [col == val for col, val in exact if val is not None]
        rows = self._rows(sa.select(t).where(*where).order_by(t.c.space_id, t.c.document_id, t.c.seq))
        return [self._chunk(r) for r in rows]

    def _stats(self, space_id: str, principals: list[list[str]]) -> tuple[int, str | None]:
        t = self.t
        r = self._rows(sa.select(sa.func.count(t.c.document_id.distinct()).label("n"),
                                 sa.func.max(t.c.meta["last_updated"].as_string()).label("ts"))
                       .where(*self._where(Scope([space_id], principals, {}))))[0]
        return r["n"], r["ts"]

    @staticmethod
    def _chunk(r) -> Chunk:
        return Chunk(r["chunk_id"], r["document_id"], r["space_id"], r["text"], r["meta"], {"read": r["acl"]}, r["seq"])


class SqliteStore(SqlStore):
    def __init__(self, path: str):
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        super().__init__(f"sqlite:///{path}")


class PostgresStore(SqlStore):
    def __init__(self, dsn: str, dimensions: int | None = None):
        super().__init__("postgresql+psycopg://" + dsn.split("://", 1)[1], dimensions)
