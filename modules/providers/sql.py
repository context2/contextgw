# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""The PostgreSQL store, on SQLAlchemy Core."""
import logging
import threading
from contextlib import contextmanager
from dataclasses import replace
from uuid import uuid4

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, TSVECTOR

from contextgw.core.config import Config
from contextgw.core.model import Chunk
from contextgw.db.models import BaseStore, Scope, bm25, index_text, terms
from contextgw.extensions import telemetry
from contextgw.providers.qdrant import QdrantIndex

log = logging.getLogger("contextgw")

CANDIDATES = 1000  # keyword candidates, by ts_rank: term frequency only, so hidden rows can't sway it
WRITES = 0x6378_7772  # advisory lock: writes hold it shared, `check` exclusively
RENAMED = [(f"{kind} IF EXISTS cx_{name}", f"contextgw_{name}") for kind, name in [
    ("TABLE", "content"), ("TABLE", "members"), ("TABLE", "access"), ("INDEX", "content_tsv"), ("INDEX", "members_doc"),
    ("SEQUENCE", "content_rid_seq")]]
PREFIXED = {  # the contextgw_ names of before 0.5.3: each table's new name, and what belongs to it
    "contextgw_content": ("content", [("INDEX", "contextgw_content_tsv", "content_tsv"),
                                      ("INDEX", "contextgw_content_pkey", "content_pkey"),
                                      ("SEQUENCE", "contextgw_content_rid_seq", "content_rid_seq")]),
    "contextgw_members": ("members", [("INDEX", "contextgw_members_doc", "members_doc"),
                                      ("INDEX", "ix_contextgw_members_rid", "ix_members_rid"),
                                      ("INDEX", "contextgw_members_pkey", "members_pkey")]),
    "contextgw_access": ("access", [("INDEX", "ix_contextgw_access_rid", "ix_access_rid"),
                                    ("INDEX", "contextgw_access_pkey", "access_pkey")])}
EMBED_BATCH = 256


ENGINES: dict[str, sa.Engine] = {}  # one connection pool per database in this process


def rename(conn, renames: dict[str, tuple[str, list[tuple[str, str, str]]]]) -> None:
    """Keep the rows of a table made under an older name: rename it and its indexes, unless the new name is taken."""
    inspector = sa.inspect(conn)
    for old, (new, parts) in renames.items():
        if inspector.has_table(old) and not inspector.has_table(new):
            conn.exec_driver_sql(f'ALTER TABLE "{old}" RENAME TO "{new}"')
            for kind, name, target in parts:
                conn.exec_driver_sql(f'ALTER {kind} IF EXISTS "{name}" RENAME TO "{target}"')


def foreign(conn, metadata: sa.MetaData) -> None:
    """Refuse to share a table name with something that is not the gateway's: the names are short and common."""
    inspector = sa.inspect(conn)
    for table in metadata.tables.values():
        if inspector.has_table(table.name) and not {c.name for c in table.columns} <= {
                c["name"] for c in inspector.get_columns(table.name)}:
            raise ValueError(f"the database already has a table named {table.name} that is not the gateway's: give "
                             "the gateway a schema of its own, with ?options=-csearch_path%3Dcontextgw in DB_DSN")


def engine(dsn: str) -> sa.Engine:
    if dsn not in ENGINES:
        url = "postgresql+psycopg://" + dsn.split("://", 1)[1]
        ENGINES[dsn] = sa.create_engine(url, connect_args={"connect_timeout": 10}, pool_pre_ping=True,
                                        pool_timeout=30)
    return ENGINES[dsn]


@contextmanager
def scratch(cfg: Config):
    """A throwaway store: the configuration pointed at a new schema and collection, both dropped afterwards."""
    name = f"contextgw_scratch_{uuid4().hex[:12]}"
    admin = engine(cfg.dsn)
    with admin.begin() as conn:
        conn.exec_driver_sql(f'CREATE SCHEMA "{name}"')
    dsn = f"{cfg.dsn}{'&' if '?' in cfg.dsn else '?'}options=-csearch_path%3D{name}"
    try:
        yield replace(cfg, dsn=dsn, qdrant_collection=name)
    finally:
        if used := ENGINES.pop(dsn, None):
            used.dispose()
        for attempt in range(3):  # a write still running there can deadlock with the drop; it then holds no locks
            try:
                with admin.begin() as conn:
                    conn.exec_driver_sql(f'DROP SCHEMA "{name}" CASCADE')
                break
            except sa.exc.OperationalError:
                if attempt == 2:
                    raise
        index = QdrantIndex(cfg.qdrant_url, name, api_key=cfg.qdrant_api_key)
        if index.ready:
            index.drop()


class PostgresStore(BaseStore):
    """Tables: `content` (a row per chunk), `members` (which space holds it), `access` (who may read it)."""

    def __init__(self, dsn: str, index: QdrantIndex):
        self.index = index
        self.lock = threading.Lock()
        self.engine = engine(dsn)
        metadata = sa.MetaData()
        columns = [sa.Column(name, kind, nullable=False) for name, kind in (
            ("chunk_id", sa.Text), ("document_id", sa.Text), ("seq", sa.Integer), ("text", sa.Text),
            ("terms", sa.Text), ("length", sa.Integer), ("meta", JSONB), ("acl", JSONB))]
        self.content = sa.Table("content", metadata, sa.Column("rid", sa.Integer, primary_key=True), *columns,
                                sa.Column("tsv", TSVECTOR, sa.Computed("to_tsvector('simple', terms)", persisted=True)),
                                sa.Index("content_tsv", "tsv", postgresql_using="gin"))
        self.members = sa.Table("members", metadata, sa.Column("space_id", sa.Text, primary_key=True),
                                sa.Column("rid", sa.Integer, primary_key=True, index=True),
                                sa.Column("document_id", sa.Text, nullable=False),
                                sa.Index("members_doc", "space_id", "document_id"))
        self.access = sa.Table("access", metadata, sa.Column("principal", sa.Text, primary_key=True),
                               sa.Column("rid", sa.Integer, primary_key=True, index=True))
        with self.engine.begin() as conn:  # before 0.1.5 the tables were cx_*: keep their rows under the new names
            conn.execute(sa.select(sa.func.pg_advisory_xact_lock(WRITES)))
            if sa.inspect(conn).has_table("cx_content") and not sa.inspect(conn).has_table("contextgw_content"):
                for old, new in RENAMED:
                    conn.exec_driver_sql(f"ALTER {old} RENAME TO {new}")
            rename(conn, PREFIXED)  # before 0.5.3 the tables were contextgw_*
            foreign(conn, metadata)
        metadata.create_all(self.engine)

    def _select(self, *columns) -> sa.Select:
        content, members = self.content, self.members
        return sa.select(*columns).select_from(content.join(members, members.c.rid == content.c.rid))

    def _where(self, scope: Scope) -> list:
        """The filters every read applies: the space versions, each grant set, and the caller's filters."""
        content, access = self.content, self.access
        where = [self.members.c.space_id.in_(scope.spaces)]
        # Every set must match: the agent's and, when acting for one, the user's.
        where.extend(content.c.rid.in_(sa.select(access.c.rid).where(access.c.principal.in_(grants)))
                     for grants in scope.principals)
        if source := scope.filters.get("source"):
            where.append(content.c.meta["source"].as_string().in_(source))
        if after := scope.filters.get("updated_after"):
            where.append(content.c.meta["last_updated"].as_string() > after)
        return where

    def _rows(self, query) -> list:
        with self.engine.connect() as conn:
            return list(conn.execute(query).mappings())

    # Writes

    def _upsert(self, chunks: list[Chunk], vectors: list[list[float]] | None = None) -> None:
        content = self.content
        points = []
        with telemetry.span("contextgw.store.upsert", chunks=len(chunks)), self.lock, self.engine.begin() as conn:
            _writing(conn)
            replaced = [(space, self._unlink(conn, space, document)) for space, document in
                        {(c.space_id, c.document_id) for c in chunks}]
            rows, granted = [], []
            for chunk in chunks:
                words = terms(index_text(chunk))
                grants = list(dict.fromkeys(chunk.acl.get("read", [])))
                granted.append(grants)
                rows.append({"chunk_id": chunk.chunk_id, "document_id": chunk.document_id, "seq": chunk.seq,
                             "text": chunk.text, "terms": " ".join(words), "length": len(words),
                             "meta": chunk.metadata, "acl": grants})
            # one statement per table for the batch; ids come back in the rows' order
            rids = conn.execute(sa.insert(content).returning(content.c.rid, sort_by_parameter_order=True),
                                rows).scalars().all() if rows else []
            if rids:
                conn.execute(sa.insert(self.members), [{"space_id": chunk.space_id, "rid": rid,
                                                         "document_id": chunk.document_id}
                                                        for chunk, rid in zip(chunks, rids, strict=True)])
            access = [{"principal": grant, "rid": rid} for grants, rid in zip(granted, rids, strict=True)
                      for grant in grants]
            if access:
                conn.execute(sa.insert(self.access), access)
            for chunk, rid, grants, vector in zip(chunks, rids, granted, vectors or [None] * len(chunks), strict=True):
                if vector is not None:
                    points.append((rid, vector, _payload([chunk.space_id], grants, chunk.metadata)))
            self.index.put(points)
            for space, rids in replaced:
                self.index.respace(rids, lambda spaces, gone=space: [s for s in spaces if s != gone])

    def _unlink(self, conn, space_id: str, document_id: str | None = None) -> list[int]:
        """Drop a document (or a whole space version) from a version, then delete content no version holds."""
        content, members = self.content, self.members
        where = members.c.space_id == space_id
        if document_id is not None:
            where = sa.and_(where, members.c.document_id == document_id)
        rids = conn.execute(sa.select(members.c.rid).where(where)).scalars().all()
        if not rids:
            return []
        conn.execute(sa.delete(members).where(where))
        unheld = ~sa.exists().where(members.c.rid == content.c.rid)
        orphans = conn.execute(sa.select(content.c.rid).where(content.c.rid.in_(rids), unheld)).scalars().all()
        for table in (self.access, content):
            conn.execute(sa.delete(table).where(table.c.rid.in_(orphans)))
        return rids

    def _delete(self, space_id: str, document_id: str | None = None) -> int:
        with self.lock, self.engine.begin() as conn:
            _writing(conn)
            rids = self._unlink(conn, space_id, document_id)
            self.index.respace(rids, lambda spaces: [s for s in spaces if s != space_id])
            return len(rids)

    def _copy(self, src: str, dst: str) -> None:
        """A new version shares every content row of `src`: only membership rows are written."""
        members = self.members
        rows = sa.select(sa.literal(dst), members.c.rid, members.c.document_id).where(members.c.space_id == src)
        with self.lock, self.engine.begin() as conn:
            _writing(conn)
            rids = conn.execute(sa.insert(members).from_select(["space_id", "rid", "document_id"], rows)
                              .returning(members.c.rid)).scalars().all()
            self.index.respace(rids, lambda spaces: [*spaces, dst])

    # Reads: every query below is scoped to what the caller may see

    def _keyword(self, q: list[str], scope: Scope, limit: int) -> list[tuple[Chunk, float]]:
        with telemetry.span("contextgw.store.keyword", limit=limit):
            return self._keyword_search(q, scope, limit)

    def _keyword_search(self, q: list[str], scope: Scope, limit: int) -> list[tuple[Chunk, float]]:
        content, where = self.content, self._where(scope)
        corpus = self._select(sa.func.count().label("n"), sa.func.avg(content.c.length).label("avgdl"))
        corpus = self._rows(corpus.where(*where))[0]
        if not corpus["n"]:
            return []
        query = sa.func.to_tsquery("simple", " | ".join(q))
        found = (self._select(content, self.members.c.space_id)
                 .where(content.c.tsv.op("@@")(query), *where)
                 .order_by(sa.func.ts_rank(content.c.tsv, query).desc())
                 .limit(CANDIDATES))
        rows = self._rows(found)
        candidates = [(row, row["chunk_id"], row["terms"], row["length"]) for row in rows]
        ranked = bm25(q, candidates, corpus["n"], float(corpus["avgdl"] or 1.0), limit)
        return [(self._chunk(row), score) for row, score in ranked]

    def _semantic(self, vector: list[float], scope: Scope, limit: int) -> list[tuple[Chunk, float]]:
        best = self.index.search(vector, scope, limit)
        if not best:
            return []
        content = self.content
        with telemetry.span("contextgw.store.rows", rows=len(best)):
            rows = self._rows(self._select(content, self.members.c.space_id)
                              .where(content.c.rid.in_(list(best)), *self._where(scope)))
        hits = [(self._chunk(row), best[row["rid"]]) for row in rows]
        return sorted(hits, key=lambda hit: (-hit[1], hit[0].chunk_id))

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

    def _docs(self, space_id: str, document_id: str | None = None) -> dict[str, tuple[str | None, str | None]]:
        content = self.content
        content_hash = content.c.meta["content_hash"].as_string().label("hash")
        source = content.c.meta["source"].as_string().label("source")
        first_chunks = self._select(content.c.document_id, content_hash, source).where(
            self.members.c.space_id == space_id, content.c.seq == 0)
        if document_id is not None:
            first_chunks = first_chunks.where(content.c.document_id == document_id)
        return {row["document_id"]: (row["hash"], row["source"]) for row in self._rows(first_chunks)}

    def _linked(self, spaces: list[str], principals: list[list[str]], entities: list[str]) -> set[str]:
        content = self.content
        mentions = content.c.meta["entities"].op("?|")(sa.literal(entities, ARRAY(sa.Text)))
        query = self._select(content.c.document_id).distinct().where(mentions,
                                                                     *self._where(Scope(spaces, principals, {})))
        return {row["document_id"] for row in self._rows(query)}

    # Consistency

    def check(self, embedder=None, repair: bool = False) -> dict:
        """Compare Qdrant with PostgreSQL, the source of truth."""
        content, members = self.content, self.members
        spaces = sa.select(sa.func.array_agg(members.c.space_id)).where(members.c.rid == content.c.rid)
        query = sa.select(content.c.rid, content.c.acl, content.c.meta, spaces.scalar_subquery().label("spaces"))
        with self.lock, self.engine.begin() as conn:
            conn.execute(sa.select(sa.func.pg_advisory_xact_lock(WRITES)))
            expected = {row["rid"]: _payload(row["spaces"], row["acl"], row["meta"])
                        for row in conn.execute(query).mappings() if row["spaces"]}
            points = self.index.payloads()
            stray = sorted(points.keys() - expected.keys())
            missing = sorted(expected.keys() - points.keys()) if embedder else []
            stale = {rid: expected[rid] for rid in expected.keys() & points.keys()
                     if _key(points[rid]) != _key(expected[rid])}
            if repair:
                self.index.delete(stray)
                self.index.overwrite(stale)
                for i in range(0, len(missing), EMBED_BATCH):
                    rows = conn.execute(sa.select(content).where(content.c.rid.in_(missing[i:i + EMBED_BATCH])))
                    rows = [{**row, "space_id": ""} for row in rows.mappings()]
                    vectors = embedder.embed([index_text(self._chunk(row)) for row in rows])
                    self.index.put([(row["rid"], vector, expected[row["rid"]])
                                    for row, vector in zip(rows, vectors, strict=True)])
        return {"rows": len(expected), "points": len(points), "stray": len(stray), "missing": len(missing),
                "stale": len(stale), "repaired": repair}

    @property
    def components(self) -> dict:
        return {"postgres": self.ping, "qdrant": self.index.ping}

    def ping(self) -> str:
        try:
            with self.engine.connect() as conn:
                conn.exec_driver_sql("SELECT 1")
        except Exception as e:
            log.warning("postgres ping failed: %s", type(e).__name__)
            return "unavailable"
        return "ok"

    @staticmethod
    def _chunk(row) -> Chunk:
        return Chunk(row["chunk_id"], row["document_id"], row["space_id"], row["text"], row["meta"],
                     {"read": row["acl"]}, row["seq"])


def _writing(conn) -> None:
    conn.execute(sa.select(sa.func.pg_advisory_xact_lock_shared(WRITES)))


def _payload(spaces: list[str], grants: list[str], meta: dict) -> dict:
    return {"spaces": spaces, "acl": grants, "source": meta.get("source"), "last_updated": meta.get("last_updated")}


def _key(payload: dict) -> tuple:
    return (sorted(payload.get("spaces") or []), sorted(payload.get("acl") or []), payload.get("source"),
            payload.get("last_updated"))
