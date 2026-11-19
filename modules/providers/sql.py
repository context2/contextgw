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
    """Tables: `content` (one immutable row per chunk), `members` (which space versions hold which rows), `access`
    (each row's grants, indexed) and `vector_table` (each row's embedding). SQLite adds the `cx_text` FTS5 index."""

    def __init__(self, url: str, dimensions: int | None = None):
        self.pg = url.startswith("postgresql")
        self.lock = threading.Lock()  # one writer at a time; reads take no lock
        self._matrix = None  # SQLite only: (row ids, unit vectors) for vector search, rebuilt after any write
        connect = {"connect_timeout": 10} if self.pg else {"check_same_thread": False, "timeout": 30}
        self.engine = sa.create_engine(url, connect_args=connect, pool_pre_ping=self.pg, pool_timeout=30)
        metadata = sa.MetaData()
        self.content = self._content_table(metadata)
        # Which (physical) space versions hold which content rows; copying a version copies only these rows.
        self.members = sa.Table("cx_members", metadata, sa.Column("space_id", sa.Text, primary_key=True),
                                sa.Column("rid", sa.Integer, primary_key=True, index=True),
                                sa.Column("document_id", sa.Text, nullable=False),
                                sa.Index("cx_members_doc", "space_id", "document_id"))
        self.access = sa.Table("cx_access", metadata, sa.Column("principal", sa.Text, primary_key=True),
                               sa.Column("rid", sa.Integer, primary_key=True, index=True))
        self.vector_table = self._vector_table(metadata, dimensions)
        self._create(metadata)

    def _content_table(self, metadata: sa.MetaData) -> sa.Table:
        document = sa.JSON().with_variant(JSONB(), "postgresql")
        columns = [sa.Column("rid", sa.Integer, primary_key=True)]
        for name, kind in (("chunk_id", sa.Text), ("document_id", sa.Text), ("seq", sa.Integer), ("text", sa.Text),
                           ("terms", sa.Text), ("length", sa.Integer), ("meta", document), ("acl", document)):
            columns.append(sa.Column(name, kind, nullable=False))
        if self.pg:  # full-text search over the analysed terms
            columns.append(sa.Column("tsv", TSVECTOR, sa.Computed("to_tsvector('simple', terms)", persisted=True)))
            columns.append(sa.Index("cx_content_tsv", "tsv", postgresql_using="gin"))
        return sa.Table("cx_content", metadata, *columns)

    def _vector_table(self, metadata: sa.MetaData, dimensions: int | None) -> sa.Table:
        if self.pg and dimensions:  # pgvector with HNSW; one table per dimension, so a new model starts clean
            from pgvector.sqlalchemy import Vector

            index = sa.Index(f"cx_vec_{dimensions}_hnsw", "vec", postgresql_using="hnsw",
                             postgresql_ops={"vec": "vector_cosine_ops"})
            return sa.Table(f"cx_vec_{dimensions}", metadata, sa.Column("rid", sa.Integer, primary_key=True),
                            sa.Column("vec", Vector(dimensions), nullable=False), index)
        return sa.Table("cx_vec", metadata, sa.Column("rid", sa.Integer, primary_key=True),
                        sa.Column("vec", sa.LargeBinary, nullable=False))  # packed float32, see _pack

    def _create(self, metadata: sa.MetaData) -> None:
        with self.engine.begin() as cx:
            if self.pg:
                cx.exec_driver_sql("CREATE EXTENSION IF NOT EXISTS vector")
            else:
                cx.exec_driver_sql("PRAGMA journal_mode = WAL")
                cx.exec_driver_sql("CREATE VIRTUAL TABLE IF NOT EXISTS cx_text USING fts5(terms)")
        metadata.create_all(self.engine)
        if self.pg:
            @sa.event.listens_for(self.engine, "connect")
            def full_recall(dbapi, _) -> None:  # iterative HNSW scans keep ACL-filtered searches at full recall
                with dbapi.cursor() as cur:
                    cur.execute("SET hnsw.iterative_scan = strict_order")
                dbapi.commit()

    def _select(self, *columns) -> sa.Select:
        """Content rows with the space version holding them."""
        content, members = self.content, self.members
        return sa.select(*columns).select_from(content.join(members, members.c.rid == content.c.rid))

    def _where(self, scope: Scope) -> list:
        """The filters every read applies: the space versions, each grant set, and the caller's filters."""
        content, access = self.content, self.access
        where = [self.members.c.space_id.in_(scope.spaces)]
        for grants in scope.principals:  # every set must match: the agent's and, when acting for one, the user's
            granted = sa.select(access.c.rid).where(access.c.principal.in_(grants))
            where.append(content.c.rid.in_(granted))
        if source := scope.filters.get("source"):
            where.append(content.c.meta["source"].as_string().in_(source))
        if after := scope.filters.get("updated_after"):
            where.append(content.c.meta["last_updated"].as_string() > after)
        return where

    def _rows(self, query) -> list:
        with self.engine.connect() as cx:  # reads take no lock: the pool and SQLite's WAL serve readers concurrently
            return list(cx.execute(query).mappings())

    # Writes

    def _upsert(self, chunks: list[Chunk], vectors: list[list[float]] | None = None) -> None:
        content = self.content
        vectors = vectors or [None] * len(chunks)
        with self.lock, self.engine.begin() as cx:
            for space, document in {(c.space_id, c.document_id) for c in chunks}:
                self._unlink(cx, space, document)  # an upsert replaces the whole document
            for chunk, vector in zip(chunks, vectors, strict=True):
                words = terms(index_text(chunk))
                grants = list(dict.fromkeys(chunk.acl.get("read", [])))
                row = {"chunk_id": chunk.chunk_id, "document_id": chunk.document_id, "seq": chunk.seq,
                       "text": chunk.text, "terms": " ".join(words), "length": len(words), "meta": chunk.metadata,
                       "acl": grants}
                rid = cx.execute(sa.insert(content).returning(content.c.rid).values(**row)).scalar_one()
                cx.execute(sa.insert(self.members).values(space_id=chunk.space_id, rid=rid,
                                                          document_id=chunk.document_id))
                if grants:
                    cx.execute(sa.insert(self.access), [{"principal": grant, "rid": rid} for grant in grants])
                if vector is not None:
                    stored = vector if self.pg else _pack(vector)
                    cx.execute(sa.insert(self.vector_table).values(rid=rid, vec=stored))
                if not self.pg:
                    cx.execute(sa.insert(FTS).values(rowid=rid, terms=" ".join(words)))
            self._matrix = None

    def _unlink(self, cx, space_id: str, document_id: str | None = None) -> int:
        """Drop a document (or a whole space version) from a version, then delete content no version holds."""
        content, members = self.content, self.members
        where = members.c.space_id == space_id
        if document_id is not None:
            where = sa.and_(where, members.c.document_id == document_id)
        rids = cx.execute(sa.select(members.c.rid).where(where)).scalars().all()
        cx.execute(sa.delete(members).where(where))
        unheld = ~sa.exists().where(members.c.rid == content.c.rid)
        orphans = cx.execute(sa.select(content.c.rid).where(content.c.rid.in_(rids), unheld)).scalars().all()
        for table in (self.access, self.vector_table, content):
            cx.execute(sa.delete(table).where(table.c.rid.in_(orphans)))
        if not self.pg:
            cx.execute(sa.delete(FTS).where(FTS.c.rowid.in_(orphans)))
        return len(rids)

    def _delete(self, space_id: str, document_id: str | None = None) -> int:
        with self.lock, self.engine.begin() as cx:
            self._matrix = None
            return self._unlink(cx, space_id, document_id)

    def _copy(self, src: str, dst: str) -> None:
        """A new version shares every content row of `src`: only membership rows are written."""
        members = self.members
        rows = sa.select(sa.literal(dst), members.c.rid, members.c.document_id).where(members.c.space_id == src)
        with self.lock, self.engine.begin() as cx:
            cx.execute(sa.insert(members).from_select(["space_id", "rid", "document_id"], rows))

    # Reads: every query below is scoped to what the caller may see

    def _keyword(self, q: list[str], scope: Scope, limit: int) -> list[tuple[Chunk, float]]:
        content, where = self.content, self._where(scope)
        corpus = self._select(sa.func.count().label("n"), sa.func.avg(content.c.length).label("avgdl"))
        corpus = self._rows(corpus.where(*where))[0]  # BM25 statistics, over visible rows only
        if not corpus["n"]:
            return []
        if self.pg:
            query = sa.func.to_tsquery("simple", " | ".join(q))
            found = (self._select(content, self.members.c.space_id)
                     .where(content.c.tsv.op("@@")(query), *where)
                     .order_by(sa.func.ts_rank(content.c.tsv, query).desc())
                     .limit(CANDIDATES))
        else:
            match = FTS.c.terms.op("MATCH")(" OR ".join(f'"{w}"' for w in q))
            matching = sa.select(FTS.c.rowid).where(match)
            found = self._select(content, self.members.c.space_id).where(content.c.rid.in_(matching), *where)
        rows = self._rows(found)
        candidates = [(row, row["chunk_id"], row["terms"], row["length"]) for row in rows]
        ranked = bm25(q, candidates, corpus["n"], float(corpus["avgdl"] or 1.0), limit)
        return [(self._chunk(row), score) for row, score in ranked]

    def _semantic(self, vector: list[float], scope: Scope, limit: int) -> list[tuple[Chunk, float]]:
        if self.pg:
            return self._semantic_pg(vector, scope, limit)
        import numpy as np

        content = self.content
        visible = [row["rid"] for row in self._rows(self._select(content.c.rid).where(*self._where(scope)))]
        size = len(vector)
        if self._matrix is None or self._matrix[1].shape[1] != size or not np.isin(visible, self._matrix[0]).all():
            self._matrix = self._load_matrix(size)
        if self._matrix is None:
            return []
        ids, unit_vectors = self._matrix
        idx = np.flatnonzero(np.isin(ids, visible))  # positions of the caller's rows in the matrix
        if not idx.size:
            return []
        query = np.asarray(vector, dtype=np.float32)
        sims = unit_vectors[idx] @ (query / (np.linalg.norm(query) or 1.0))
        top = np.argpartition(-sims, min(limit, len(sims)) - 1)[:limit]  # O(n) selection, then fetch only these
        best = {int(ids[idx[i]]): float(sims[i]) for i in top}
        rows = self._rows(self._select(content, self.members.c.space_id)
                          .where(content.c.rid.in_(list(best)), self.members.c.space_id.in_(scope.spaces)))
        hits = [(self._chunk(row), best[row["rid"]]) for row in rows]
        return sorted(hits, key=lambda hit: (-hit[1], hit[0].chunk_id))

    def _semantic_pg(self, vector: list[float], scope: Scope, limit: int) -> list[tuple[Chunk, float]]:
        content, vectors = self.content, self.vector_table
        distance = vectors.c.vec.cosine_distance(vector)
        query = (self._select(content, self.members.c.space_id, (1 - distance).label("score"))
                 .join(vectors, vectors.c.rid == content.c.rid)
                 .where(*self._where(scope))
                 .order_by(distance)
                 .limit(limit))
        return [(self._chunk(row), float(row["score"])) for row in self._rows(query)]

    def _load_matrix(self, size: int):
        """Every stored vector of `size` dimensions as (row ids, float32 matrix), or None when there are none.
        Vectors of another size, left by an earlier embedding model until re-embedded, are skipped."""
        import numpy as np

        rows = [row for row in self._rows(sa.select(self.vector_table.c.rid, self.vector_table.c.vec))
                if len(row["vec"]) == size * 4]  # packed float32
        if not rows:
            return None
        ids = np.array([row["rid"] for row in rows], dtype=np.int64)
        matrix = np.frombuffer(b"".join(row["vec"] for row in rows), dtype=np.float32).reshape(len(rows), -1)
        return ids, matrix

    def _chunks(self, spaces, principals, document_id=None, chunk_id=None) -> list[Chunk]:
        content = self.content
        where = self._where(Scope(spaces, principals, {}))
        if document_id is not None:
            where.append(content.c.document_id == document_id)
        if chunk_id is not None:
            where.append(content.c.chunk_id == chunk_id)
        query = (self._select(content, self.members.c.space_id).where(*where)
                 .order_by(self.members.c.space_id, content.c.document_id, content.c.seq))
        return [self._chunk(row) for row in self._rows(query)]

    def _stats(self, space_id: str, principals: list[list[str]]) -> tuple[int, str | None]:
        content = self.content
        count = sa.func.count(content.c.document_id.distinct()).label("n")
        newest = sa.func.max(content.c.meta["last_updated"].as_string()).label("ts")
        row = self._rows(self._select(count, newest).where(*self._where(Scope([space_id], principals, {}))))[0]
        return row["n"], row["ts"]

    def _docs(self, space_id: str) -> dict[str, tuple[str | None, str | None]]:
        content = self.content
        content_hash = content.c.meta["content_hash"].as_string().label("hash")
        source = content.c.meta["source"].as_string().label("source")
        first_chunks = self._select(content.c.document_id, content_hash, source).where(
            self.members.c.space_id == space_id, content.c.seq == 0)
        return {row["document_id"]: (row["hash"], row["source"]) for row in self._rows(first_chunks)}

    def _linked(self, spaces: list[str], principals: list[list[str]], entities: list[str]) -> set[str]:
        content = self.content
        if self.pg:  # the entities array holds any of these
            mentions = content.c.meta["entities"].op("?|")(sa.literal(entities, ARRAY(sa.Text)))
        else:
            each = sa.func.json_each(content.c.meta, "$.entities").table_valued("value")
            mentions = sa.exists(sa.select(sa.literal(1)).select_from(each).where(each.c.value.in_(entities)))
        query = self._select(content.c.document_id).distinct().where(mentions,
                                                                     *self._where(Scope(spaces, principals, {})))
        return {row["document_id"] for row in self._rows(query)}

    @staticmethod
    def _chunk(row) -> Chunk:
        return Chunk(row["chunk_id"], row["document_id"], row["space_id"], row["text"], row["meta"],
                     {"read": row["acl"]}, row["seq"])


class SqliteStore(SqlStore):
    def __init__(self, path: str):
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        super().__init__(f"sqlite:///{path}")


class PostgresStore(SqlStore):
    def __init__(self, dsn: str, dimensions: int | None = None):
        super().__init__("postgresql+psycopg://" + dsn.split("://", 1)[1], dimensions)
