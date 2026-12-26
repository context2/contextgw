# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The PostgreSQL store, on SQLAlchemy Core: content, grants, versions, keyword search and the pgvector vectors."""
import logging
import threading
import warnings
from contextlib import contextmanager
from dataclasses import replace
from uuid import uuid4

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, TSVECTOR

from contextgw.core.config import Config
from contextgw.core.model import Chunk
from contextgw.db.models import BaseStore, Scope, bm25, index_text, terms
from contextgw.extensions import telemetry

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
HNSW_LIMIT = 2000  # pgvector indexes vectors of up to this many dimensions; larger ones are searched exactly
VECTOR_INDEX = "CONTENT_EMBEDDING"
# Tables and columns are upper case. Each lower-case table of before 0.9.4 -> its name, its columns, its indexes.
UPPERCASED = {
    "content": ("CONTENT", ["rid", "chunk_id", "document_id", "seq", "text", "terms", "length", "meta", "acl", "tsv",
                            "embedding"],
                [("INDEX", "content_tsv", "CONTENT_TSV"), ("INDEX", "content_pkey", "CONTENT_pkey"),
                 ("INDEX", "content_embedding", "CONTENT_EMBEDDING"), ("SEQUENCE", "content_rid_seq",
                                                                       "CONTENT_RID_SEQ")]),
    "members": ("MEMBERS", ["space_id", "rid", "document_id"],
                [("INDEX", "members_doc", "MEMBERS_DOC"), ("INDEX", "ix_members_rid", "IX_MEMBERS_RID"),
                 ("INDEX", "members_pkey", "MEMBERS_pkey")]),
    "access": ("ACCESS", ["principal", "rid"],
               [("INDEX", "ix_access_rid", "IX_ACCESS_RID"), ("INDEX", "access_pkey", "ACCESS_pkey")]),
    "tokens": ("TOKENS", ["jti", "digest", "entry"],
               [("INDEX", "ix_tokens_digest", "IX_TOKENS_DIGEST"), ("INDEX", "tokens_pkey", "TOKENS_pkey")]),
}
TSV = "to_tsvector('simple', \"TERMS\")"  # the keyword index's column is computed from the terms
RENAMED_COLUMNS = {"key": "ENTRY_KEY"}  # a column whose upper-case name is not its old name in capitals


ENGINES: dict[str, sa.Engine] = {}  # one connection pool per database in this process


class Vector(sa.types.UserDefinedType):
    """pgvector's `vector`, written and cast as text, so the gateway needs no client package for it."""

    cache_ok = True

    def __init__(self, schema: str = "public"):
        self.schema = schema

    def get_col_spec(self, **kw):
        return f'"{self.schema}".vector'  # qualified, so the extension need not be on the search_path


EMBEDDING = sa.column("EMBEDDING")


def literal(vector: list[float]) -> str:
    return "[" + ",".join(format(x, ".9g") for x in vector) + "]"


def rename(conn, renames: dict[str, tuple[str, list[tuple[str, str, str]]]]) -> None:
    """Keep the rows of a table made under an older name: rename it and its indexes, unless the new name is taken."""
    inspector = sa.inspect(conn)
    for old, (new, parts) in renames.items():
        if inspector.has_table(old) and not inspector.has_table(new):
            conn.exec_driver_sql(f'ALTER TABLE "{old}" RENAME TO "{new}"')
            for kind, name, target in parts:
                conn.exec_driver_sql(f'ALTER {kind} IF EXISTS "{name}" RENAME TO "{target}"')


def uppercase(conn, *tables: str) -> None:
    """Keep the rows of a lower-case table from before 0.9.4: rename it, its columns and indexes to upper case."""
    inspector = sa.inspect(conn)
    for old in tables:
        new, columns, parts = UPPERCASED.get(old) or (old.upper(), ["key", "entry"], [  # a key and entry table
            ("INDEX", f"{old}_pkey", f"{old.upper()}_pkey")])
        if not inspector.has_table(old) or inspector.has_table(new):
            continue
        have = {c["name"] for c in inspector.get_columns(old)}
        required = {c for c in columns if c not in ("embedding", "tsv")}
        if not required <= have:
            continue
        conn.exec_driver_sql(f'ALTER TABLE "{old}" RENAME TO "{new}"')
        for column in columns:
            if column in have:
                target = RENAMED_COLUMNS.get(column, column.upper())
                conn.exec_driver_sql(f'ALTER TABLE "{new}" RENAME COLUMN "{column}" TO "{target}"')
        for kind, name, target in parts:
            conn.exec_driver_sql(f'ALTER {kind} IF EXISTS "{name}" RENAME TO "{target}"')


def foreign(conn, metadata: sa.MetaData) -> None:
    """Refuse to share a table name with something that is not the gateway's: the names are short and common."""
    inspector = sa.inspect(conn)
    for table in metadata.tables.values():
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", sa.exc.SAWarning)  # it does not know pgvector's column type, and need not
            have = {c["name"] for c in inspector.get_columns(table.name)} if inspector.has_table(table.name) else None
        if have is not None and not {c.name for c in table.columns} <= have:
            raise ValueError(f"the database already has a table named {table.name} that is not the gateway's: give "
                             "the gateway a schema of its own, with ?options=-csearch_path%3Dcontextgw in DB_DSN")


def engine(dsn: str) -> sa.Engine:
    if dsn not in ENGINES:
        url = "postgresql+psycopg://" + dsn.split("://", 1)[1]
        ENGINES[dsn] = sa.create_engine(url, connect_args={"connect_timeout": 10}, pool_pre_ping=True,
                                        pool_timeout=30)
    return ENGINES[dsn]


def create_missing(metadata: sa.MetaData, eng: sa.Engine) -> None:
    """`create_all` only when a table is missing: when all exist, as at every restart, one query instead of one each."""
    probes = ", ".join(f"to_regclass('\"{table.name}\"')" for table in metadata.sorted_tables)
    with eng.connect() as conn:
        if None not in conn.exec_driver_sql(f"SELECT {probes}").one():
            return
    metadata.create_all(eng)


@contextmanager
def scratch(cfg: Config):
    """A throwaway store: the configuration pointed at a new schema, dropped afterwards."""
    name = f"contextgw_scratch_{uuid4().hex[:12]}"
    admin = engine(cfg.dsn)
    with admin.begin() as conn:
        conn.exec_driver_sql("CREATE EXTENSION IF NOT EXISTS vector")  # in the default schema, for every scratch one
        conn.exec_driver_sql(f'CREATE SCHEMA "{name}"')
    dsn = f"{cfg.dsn}{'&' if '?' in cfg.dsn else '?'}options=-csearch_path%3D{name}"
    try:
        yield replace(cfg, dsn=dsn)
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


class PostgresStore(BaseStore):
    """Tables: CONTENT (a row per chunk), MEMBERS (which space holds it), ACCESS (who may read it)."""

    def __init__(self, dsn: str, dimensions: int | None = None, replace_mismatch: bool = False):
        self.dimensions = dimensions  # none: keyword search only, and no vector column is made
        self.vector = Vector()  # the extension's own schema, found when the column is made
        self.replaced = False  # the vectors were dropped here for a new size, so every chunk needs embedding again
        self.lock = threading.Lock()
        self.engine = engine(dsn)
        metadata = sa.MetaData()
        def column(name: str, kind, **options) -> sa.Column:
            """A column named in upper case in the database, and in lower case in the code."""
            return sa.Column(name.upper(), kind, key=name, **options)

        columns = [column(name, kind, nullable=False) for name, kind in (
            ("chunk_id", sa.Text), ("document_id", sa.Text), ("seq", sa.Integer), ("text", sa.Text),
            ("terms", sa.Text), ("length", sa.Integer), ("meta", JSONB), ("acl", JSONB))]
        self.content = sa.Table("CONTENT", metadata, column("rid", sa.Integer, primary_key=True), *columns,
                                sa.Column("TSV", TSVECTOR, sa.Computed(TSV, persisted=True), key="tsv"),
                                sa.Index("CONTENT_TSV", "tsv", postgresql_using="gin"))
        self.members = sa.Table("MEMBERS", metadata, column("space_id", sa.Text, primary_key=True),
                                column("rid", sa.Integer, primary_key=True),
                                column("document_id", sa.Text, nullable=False),
                                sa.Index("IX_MEMBERS_RID", "rid"), sa.Index("MEMBERS_DOC", "space_id", "document_id"))
        self.access = sa.Table("ACCESS", metadata, column("principal", sa.Text, primary_key=True),
                               column("rid", sa.Integer, primary_key=True), sa.Index("IX_ACCESS_RID", "rid"))
        with self.engine.begin() as conn:  # before 0.1.5 the tables were cx_*: keep their rows under the new names
            conn.execute(sa.select(sa.func.pg_advisory_xact_lock(WRITES)))
            if sa.inspect(conn).has_table("cx_content") and not sa.inspect(conn).has_table("contextgw_content"):
                for old, new in RENAMED:
                    conn.exec_driver_sql(f"ALTER {old} RENAME TO {new}")
            rename(conn, PREFIXED)  # before 0.5.3 the tables were contextgw_*
            uppercase(conn, "content", "members", "access")  # before 0.9.4 their names and columns were lower case
            foreign(conn, metadata)
        metadata.create_all(self.engine)
        if dimensions:
            self._ensure_vectors(dimensions, replace_mismatch)

    def _ensure_vectors(self, dimensions: int, replace_mismatch: bool) -> None:
        """The `embedding` column and its index, sized for the embedder; one of another size is rebuilt or refused."""
        with self.engine.begin() as conn:
            where = ("SELECT n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace "
                     "WHERE e.extname = 'vector'")
            if not (schema := conn.exec_driver_sql(where).scalar()):
                try:
                    with conn.begin_nested():
                        conn.exec_driver_sql("CREATE EXTENSION vector")
                except sa.exc.DBAPIError as e:
                    raise ValueError("the database has no pgvector extension. Run CREATE EXTENSION vector in it as a "
                                     "user who may, or use PostgreSQL with pgvector (Neon, Supabase, RDS, Cloud "
                                     "SQL, Azure and the pgvector/pgvector image all have it)") from e
                schema = conn.exec_driver_sql(where).scalar()
            self.vector = Vector(schema)
            conn.execute(sa.select(sa.func.pg_advisory_xact_lock(WRITES)))  # replicas starting together take turns
            size = conn.exec_driver_sql("SELECT a.atttypmod FROM pg_attribute a WHERE "
                                        "a.attrelid = to_regclass('\"CONTENT\"') AND a.attname = 'EMBEDDING' "
                                        "AND NOT a.attisdropped").scalar()
            if size is not None and size != dimensions:
                if not replace_mismatch:
                    raise ValueError(f"the content table holds {size}-dimension vectors but the embedder makes "
                                     f"{dimensions}; start with the console enabled to embed everything again")
                log.warning("the content table holds %d-dimension vectors but the embedder makes %d: dropping them; "
                            "every chunk is embedded again from its text", size, dimensions)
                conn.exec_driver_sql(f'DROP INDEX IF EXISTS "{VECTOR_INDEX}"')
                conn.exec_driver_sql('ALTER TABLE "CONTENT" DROP COLUMN "EMBEDDING"')
                size, self.replaced = None, True
            if size is None:
                kind = f"{self.vector.get_col_spec()}({int(dimensions)})"
                conn.exec_driver_sql(f'ALTER TABLE "CONTENT" ADD COLUMN "EMBEDDING" {kind}')
            if dimensions <= HNSW_LIMIT:
                conn.exec_driver_sql(f'CREATE INDEX IF NOT EXISTS "{VECTOR_INDEX}" ON "CONTENT" '
                                     f'USING hnsw ("EMBEDDING" "{self.vector.schema}".vector_cosine_ops)')

    def _set_vector(self):
        return sa.text(f'UPDATE "CONTENT" SET "EMBEDDING" = CAST(:vector AS {self.vector.get_col_spec()}) '
                       'WHERE "RID" = :rid')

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
        if vectors and not self.dimensions:  # opened for keyword search, then handed vectors: make room for them
            self.dimensions = len(vectors[0])
            self._ensure_vectors(self.dimensions, False)
        with telemetry.span("contextgw.store.upsert", chunks=len(chunks)), self.lock, self.engine.begin() as conn:
            _writing(conn)
            for space, document in {(c.space_id, c.document_id) for c in chunks}:
                self._unlink(conn, space, document)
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
            if self.dimensions and vectors:
                written = [{"vector": literal(vector), "rid": rid}
                           for rid, vector in zip(rids, vectors, strict=True) if vector is not None]
                conn.execute(self._set_vector(), written)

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
            return len(self._unlink(conn, space_id, document_id))

    def _copy(self, src: str, dst: str) -> None:
        """A new version shares every content row of `src`: only membership rows are written."""
        members = self.members
        rows = sa.select(sa.literal(dst), members.c.rid, members.c.document_id).where(members.c.space_id == src)
        with self.lock, self.engine.begin() as conn:
            _writing(conn)
            columns = [members.c.space_id, members.c.rid, members.c.document_id]
            conn.execute(sa.insert(members).from_select(columns, rows))

    # Reads: every query below is scoped to what the caller may see

    def _keyword(self, q: list[str], scope: Scope, limit: int) -> list[tuple[Chunk, float]]:
        with telemetry.span("contextgw.store.keyword", limit=limit):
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
            candidates = [(row, row["CHUNK_ID"], row["TERMS"], row["LENGTH"]) for row in self._rows(found)]
            ranked = bm25(q, candidates, corpus["n"], float(corpus["avgdl"] or 1.0), limit)
            return [(self._chunk(row), score) for row, score in ranked]

    def _semantic(self, vector: list[float], scope: Scope, limit: int) -> list[tuple[Chunk, float]]:
        if not self.dimensions:
            return []
        content, wanted = self.content, sa.cast(sa.literal(literal(vector)), self.vector)
        operator = f'OPERATOR("{self.vector.schema}".<=>)'
        distance = sa.type_coerce(EMBEDDING.op(operator)(wanted), sa.Float)  # cosine distance: 0 is the same direction
        query = (self._select(content, self.members.c.space_id, (1 - distance).label("score"))
                 .where(EMBEDDING.is_not(None), *self._where(scope)).order_by(distance).limit(limit))
        with telemetry.span("contextgw.store.vectors", limit=limit), self.engine.connect() as conn:
            # the index yields its nearest rows first and the filters drop some: let it keep looking until it has enough
            conn.exec_driver_sql("SELECT set_config('hnsw.iterative_scan', 'relaxed_order', true), "
                                 f"set_config('hnsw.ef_search', '{min(1000, max(100, limit * 2))}', true)")
            rows = list(conn.execute(query).mappings())
        hits = [(self._chunk(row), float(row["score"])) for row in rows]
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

    def embed_missing(self, embedder) -> int:
        """Embed the rows that have no vector, such as those written before pgvector or by a sync that was cut off."""
        if not self.dimensions:
            return 0
        content, done = self.content, 0
        while True:
            with self.engine.begin() as conn:  # rows another replica is embedding are skipped: replicas share the work
                rows = conn.execute(sa.select(content).where(EMBEDDING.is_(None)).order_by(content.c.rid)
                                    .limit(EMBED_BATCH).with_for_update(skip_locked=True)).mappings().all()
                if not rows:
                    return done
                chunks = [self._chunk({**row, "SPACE_ID": ""}) for row in rows]
                vectors = embedder.embed([index_text(chunk) for chunk in chunks])
                conn.execute(self._set_vector(), [{"vector": literal(vector), "rid": row["RID"]}
                                                  for row, vector in zip(rows, vectors, strict=True)])
            done += len(rows)

    def check(self, embedder=None, repair: bool = False) -> dict:
        """How many rows hold a vector and how many do not; `repair` embeds the ones that do not."""
        content = self.content
        with self.engine.connect() as conn:
            count = sa.select(sa.func.count()).select_from(content)
            rows = conn.execute(count).scalar()
            missing = conn.execute(count.where(EMBEDDING.is_(None))).scalar() if self.dimensions else 0
        repaired = self.embed_missing(embedder) if repair and embedder else 0
        embedded = rows - missing + repaired
        return {"rows": rows, "embedded": embedded, "missing": missing - repaired, "repaired": repaired}

    @property
    def components(self) -> dict:
        return {"postgres": self.ping}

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
        return Chunk(row["CHUNK_ID"], row["DOCUMENT_ID"], row["SPACE_ID"], row["TEXT"], row["META"],
                     {"read": row["ACL"]}, row["SEQ"])


def _writing(conn) -> None:
    conn.execute(sa.select(sa.func.pg_advisory_xact_lock_shared(WRITES)))
