# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""SQL backends on SQLAlchemy Core: SQLite (default; one file, FTS5 and an in-memory vector matrix) and PostgreSQL
(`postgres` extra; tsvector and pgvector with HNSW). Content rows are immutable and shared by every version holding
them (copy-on-write), and grants sit in an indexed table that every read filters on before scoring."""
import math
import threading
from array import array
from pathlib import Path

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, TSVECTOR

from cx.core.model import Chunk
from cx.db.models import BaseStore, Scope, bm25, index_text, terms

FTS = sa.table("cx_text", sa.column("rowid"), sa.column("terms"))  # SQLite only: FTS5, keyed by content rid
CANDIDATES = 1000  # Postgres keyword candidates, by ts_rank: term frequency only, so hidden rows can't sway it


def _pack(vector: list[float]) -> bytes:
    """Unit-normalised float32 bytes, so a dot product is cosine similarity."""
    norm = math.sqrt(sum(x * x for x in vector)) or 1.0
    return array("f", (x / norm for x in vector)).tobytes()


class SqlStore(BaseStore):
    def __init__(self, url: str, dimensions: int | None = None):
        self.pg, self.lock, self._vectors, md = url.startswith("postgresql"), threading.Lock(), None, sa.MetaData()
        connect = {"connect_timeout": 10} if self.pg else {"check_same_thread": False, "timeout": 30}
        self.engine = sa.create_engine(url, connect_args=connect, pool_pre_ping=self.pg, pool_timeout=30)
        doc, pg = sa.JSON().with_variant(JSONB(), "postgresql"), self.pg
        fulltext = [sa.Column("tsv", TSVECTOR, sa.Computed("to_tsvector('simple', terms)", persisted=True)),
                    sa.Index("cx_content_tsv", "tsv", postgresql_using="gin")] if pg else []
        self.t = sa.Table("cx_content", md, sa.Column("rid", sa.Integer, primary_key=True), *(
            sa.Column(name, kind, nullable=False) for name, kind in (
                ("chunk_id", sa.Text), ("document_id", sa.Text), ("seq", sa.Integer), ("text", sa.Text),
                ("terms", sa.Text), ("length", sa.Integer), ("meta", doc), ("acl", doc))), *fulltext)
        # Which (physical) space versions hold which content rows; copying a version copies only these rows.
        self.m = sa.Table("cx_members", md, sa.Column("space_id", sa.Text, primary_key=True),
                          sa.Column("rid", sa.Integer, primary_key=True, index=True),
                          sa.Column("document_id", sa.Text, nullable=False),
                          sa.Index("cx_members_doc", "space_id", "document_id"))
        self.g = sa.Table("cx_access", md, sa.Column("principal", sa.Text, primary_key=True),
                          sa.Column("rid", sa.Integer, primary_key=True, index=True))
        if pg and dimensions:  # one vector table per dimension, so a new embedding model starts clean
            from pgvector.sqlalchemy import Vector
            self.v = sa.Table(f"cx_vec_{dimensions}", md, sa.Column("rid", sa.Integer, primary_key=True),
                              sa.Column("vec", Vector(dimensions), nullable=False),
                              sa.Index(f"cx_vec_{dimensions}_hnsw", "vec", postgresql_using="hnsw",
                                       postgresql_ops={"vec": "vector_cosine_ops"}))
        else:
            self.v = sa.Table("cx_vec", md, sa.Column("rid", sa.Integer, primary_key=True),
                              sa.Column("vec", sa.LargeBinary, nullable=False))
        with self.engine.begin() as cx:
            cx.exec_driver_sql("CREATE EXTENSION IF NOT EXISTS vector" if pg else "PRAGMA journal_mode = WAL")
            if not pg:
                cx.exec_driver_sql("CREATE VIRTUAL TABLE IF NOT EXISTS cx_text USING fts5(terms)")
        md.create_all(self.engine)
        if pg:
            @sa.event.listens_for(self.engine, "connect")
            def full_recall(dbapi, _) -> None:  # iterative HNSW scans keep ACL-filtered searches at full recall
                with dbapi.cursor() as cur:
                    cur.execute("SET hnsw.iterative_scan = strict_order")
                dbapi.commit()

    def _select(self, *columns) -> sa.Select:
        """Content rows with the space version holding them."""
        return sa.select(*columns).select_from(self.t.join(self.m, self.m.c.rid == self.t.c.rid))

    def _where(self, scope: Scope) -> list:
        t, g = self.t, self.g
        where = [self.m.c.space_id.in_(scope.spaces),
                 *(t.c.rid.in_(sa.select(g.c.rid).where(g.c.principal.in_(grants))) for grants in scope.principals)]
        if source := scope.filters.get("source"):
            where.append(t.c.meta["source"].as_string().in_(source))
        if after := scope.filters.get("updated_after"):
            where.append(t.c.meta["last_updated"].as_string() > after)
        return where

    def _rows(self, query) -> list:
        with self.engine.connect() as cx:  # reads take no lock: the pool and SQLite's WAL serve readers concurrently
            return list(cx.execute(query).mappings())

    # Writes

    def _upsert(self, chunks: list[Chunk], vectors: list[list[float]] | None = None) -> None:
        t = self.t
        with self.lock, self.engine.begin() as cx:
            for space, document in {(c.space_id, c.document_id) for c in chunks}:
                self._unlink(cx, space, document)
            for c, v in zip(chunks, vectors or [None] * len(chunks), strict=True):
                words, grants = terms(index_text(c)), list(dict.fromkeys(c.acl.get("read", [])))
                rid = cx.execute(sa.insert(t).returning(t.c.rid).values(
                    chunk_id=c.chunk_id, document_id=c.document_id, seq=c.seq, text=c.text, terms=" ".join(words),
                    length=len(words), meta=c.metadata, acl=grants)).scalar_one()
                cx.execute(sa.insert(self.m).values(space_id=c.space_id, rid=rid, document_id=c.document_id))
                if grants:
                    cx.execute(sa.insert(self.g), [{"principal": p, "rid": rid} for p in grants])
                if v is not None:
                    cx.execute(sa.insert(self.v).values(rid=rid, vec=v if self.pg else _pack(v)))
                if not self.pg:
                    cx.execute(sa.insert(FTS).values(rowid=rid, terms=" ".join(words)))
            self._vectors = None

    def _unlink(self, cx, space_id: str, document_id: str | None = None) -> int:
        """Drop a document (or a whole space version) from a version, then delete content no version holds."""
        m, t = self.m, self.t
        where = (m.c.space_id == space_id) & (m.c.document_id == document_id if document_id is not None else sa.true())
        rids = cx.execute(sa.select(m.c.rid).where(where)).scalars().all()
        cx.execute(sa.delete(m).where(where))
        orphans = cx.execute(sa.select(t.c.rid).where(t.c.rid.in_(rids), ~sa.exists().where(m.c.rid == t.c.rid)))
        orphans = orphans.scalars().all()
        for table in (self.g, self.v, self.t) + ((FTS,) if not self.pg else ()):
            cx.execute(sa.delete(table).where((table.c.rowid if table is FTS else table.c.rid).in_(orphans)))
        return len(rids)

    def _delete(self, space_id: str, document_id: str | None = None) -> int:
        with self.lock, self.engine.begin() as cx:
            self._vectors = None
            return self._unlink(cx, space_id, document_id)

    def _copy(self, src: str, dst: str) -> None:
        """A new version shares every content row of `src`: only membership rows are written."""
        m = self.m
        with self.lock, self.engine.begin() as cx:
            cx.execute(sa.insert(m).from_select(["space_id", "rid", "document_id"], sa.select(
                sa.literal(dst), m.c.rid, m.c.document_id).where(m.c.space_id == src)))

    # Reads: every query below is scoped to what the caller may see

    def _keyword(self, q: list[str], scope: Scope, limit: int) -> list[tuple[Chunk, float]]:
        t, where = self.t, self._where(scope)
        corpus = self._rows(self._select(sa.func.count().label("n"), sa.func.avg(t.c.length).label("avgdl"))
                            .where(*where))[0]
        if not corpus["n"]:
            return []
        if self.pg:
            query = sa.func.to_tsquery("simple", " | ".join(q))
            found = (self._select(t, self.m.c.space_id).where(t.c.tsv.op("@@")(query), *where)
                     .order_by(sa.func.ts_rank(t.c.tsv, query).desc()).limit(CANDIDATES))
        else:
            match = FTS.c.terms.op("MATCH")(" OR ".join(f'"{w}"' for w in q))
            found = self._select(t, self.m.c.space_id).where(t.c.rid.in_(sa.select(FTS.c.rowid).where(match)), *where)
        rows = self._rows(found)
        ranked = bm25(q, [(r, r["chunk_id"], r["terms"], r["length"]) for r in rows], corpus["n"],
                      float(corpus["avgdl"] or 1.0), limit)
        return [(self._chunk(r), s) for r, s in ranked]

    def _semantic(self, vector: list[float], scope: Scope, limit: int) -> list[tuple[Chunk, float]]:
        t, v = self.t, self.v
        if self.pg:
            distance = v.c.vec.cosine_distance(vector)
            rows = self._rows(self._select(t, self.m.c.space_id, (1 - distance).label("score"))
                              .join(v, v.c.rid == t.c.rid).where(*self._where(scope)).order_by(distance).limit(limit))
            return [(self._chunk(r), float(r["score"])) for r in rows]
        import numpy as np

        visible = [r["rid"] for r in self._rows(self._select(t.c.rid).where(*self._where(scope)))]
        if self._vectors is None or not np.isin(visible, self._vectors[0]).all():  # rebuilt after any write
            pairs = self._rows(sa.select(v.c.rid, v.c.vec))
            self._vectors = (np.array([p["rid"] for p in pairs], dtype=np.int64), np.frombuffer(
                b"".join(p["vec"] for p in pairs), dtype=np.float32).reshape(len(pairs), -1)) if pairs else None
        if self._vectors is None or not (idx := np.flatnonzero(np.isin(self._vectors[0], visible))).size:
            return []
        query = np.asarray(vector, dtype=np.float32)
        sims = self._vectors[1][idx] @ (query / (np.linalg.norm(query) or 1.0))
        top = np.argpartition(-sims, min(limit, len(sims)) - 1)[:limit]  # O(n) selection, then fetch only these
        best = {int(self._vectors[0][idx[i]]): float(sims[i]) for i in top}
        rows = self._rows(self._select(t, self.m.c.space_id).where(t.c.rid.in_(list(best)),
                                                                   self.m.c.space_id.in_(scope.spaces)))
        return sorted(((self._chunk(r), best[r["rid"]]) for r in rows), key=lambda cs: (-cs[1], cs[0].chunk_id))

    def _chunks(self, spaces, principals, document_id=None, chunk_id=None) -> list[Chunk]:
        t = self.t
        exact = ((t.c.document_id, document_id), (t.c.chunk_id, chunk_id))
        where = self._where(Scope(spaces, principals, {})) + [col == val for col, val in exact if val is not None]
        rows = self._rows(self._select(t, self.m.c.space_id).where(*where)
                          .order_by(self.m.c.space_id, t.c.document_id, t.c.seq))
        return [self._chunk(r) for r in rows]

    def _stats(self, space_id: str, principals: list[list[str]]) -> tuple[int, str | None]:
        t = self.t
        r = self._rows(self._select(sa.func.count(t.c.document_id.distinct()).label("n"),
                                    sa.func.max(t.c.meta["last_updated"].as_string()).label("ts"))
                       .where(*self._where(Scope([space_id], principals, {}))))[0]
        return r["n"], r["ts"]

    def _docs(self, space_id: str) -> dict[str, tuple[str | None, str | None]]:
        t = self.t
        rows = self._rows(self._select(t.c.document_id, t.c.meta["content_hash"].as_string().label("hash"),
                                       t.c.meta["source"].as_string().label("source"))
                          .where(self.m.c.space_id == space_id, t.c.seq == 0))
        return {r["document_id"]: (r["hash"], r["source"]) for r in rows}

    def _linked(self, spaces: list[str], principals: list[list[str]], entities: list[str]) -> set[str]:
        t = self.t
        if self.pg:
            mentions = t.c.meta["entities"].op("?|")(sa.literal(entities, ARRAY(sa.Text)))
        else:
            each = sa.func.json_each(t.c.meta, "$.entities").table_valued("value")
            mentions = sa.exists(sa.select(sa.literal(1)).select_from(each).where(each.c.value.in_(entities)))
        rows = self._rows(self._select(t.c.document_id).distinct()
                          .where(mentions, *self._where(Scope(spaces, principals, {}))))
        return {r["document_id"] for r in rows}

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
