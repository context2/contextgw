# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The store contract: isolation, ranking and versions on PostgreSQL with pgvector."""

from dataclasses import replace

import pytest

from contextgw.core.model import Chunk, ContextgwError
from contextgw.db.crud import open_store
from contextgw.extensions.quality import evaluate, load_cases
from contextgw.services.context import Context
from contextgw.services.ingest.pipeline import sync

from ..conftest import ROOT, HashEmbedder

PUBLIC = [["agent:x", "*"]]


@pytest.fixture
def store(cfg):
    return open_store(cfg, HashEmbedder.dimensions)


def chunk(cid, doc, space, text, read=("*",)):
    return Chunk(cid, doc, space, text, {"source": "test"}, {"read": list(read)})


def put(store, *chunks):
    store.upsert(list(chunks), HashEmbedder().embed([c.text for c in chunks]))


def ids(hits):
    return [c.chunk_id for c, _ in hits]


def test_space_and_acl_isolation(store):
    put(store, chunk("c1", "d1", "a", "rotate credentials"))
    put(store, chunk("c2", "d2", "b", "rotate credentials"))
    put(store, chunk("c3", "d3", "a", "rotate credentials secret", read=["group:x"]))
    assert ids(store.search("rotate", None, ["a"], PUBLIC, {}, 10)) == ["c1"]


def test_every_principal_set_must_match(store):
    put(store, chunk("c1", "d1", "a", "alpha", read=["user:alice"]))
    assert store.search("alpha", None, ["a"], [["agent:bot", "*"], ["user:alice", "*"]], {}, 5) == []
    assert ids(store.search("alpha", None, ["a"], [["user:alice", "*"]], {}, 5)) == ["c1"]


def test_hidden_documents_do_not_influence_scores(store):
    put(store, chunk("c1", "d1", "a", "rotate the vault credentials"), chunk("c2", "d2", "a", "deploy payments"))
    before = store.search("vault credentials", None, ["a"], PUBLIC, {}, 10)
    hidden = [chunk(f"h{i}", f"hidden{i}", "a", "vault vault credentials", read=["group:secret"]) for i in range(20)]
    put(store, *hidden)
    after = store.search("vault credentials", None, ["a"], PUBLIC, {}, 10)
    assert [(c.chunk_id, round(s, 6)) for c, s in after] == [(c.chunk_id, round(s, 6)) for c, s in before]


@pytest.mark.parametrize("mode", ["vector", "hybrid"])
def test_vector_and_hybrid_respect_acl(store, mode):
    put(store, chunk("pub", "d1", "a", "deploy rollback guide"),
        chunk("sec", "d2", "a", "deploy rollback guide secret", read=["group:security"]))
    vector = HashEmbedder().embed(["deploy rollback"])[0]
    query = "" if mode == "vector" else "deploy rollback"
    assert ids(store.search(query, vector, ["a"], PUBLIC, {}, 10)) == ["pub"]
    found = store.search(query, vector, ["a"], [["group:security", "*"]], {}, 10)
    assert set(ids(found)) == {"pub", "sec"}


def test_revocation_and_replacement(store):
    put(store, chunk("c1", "d1", "a", "alpha", read=["group:x"]))
    put(store, chunk("c1", "d1", "a", "alpha", read=["group:y"]))
    assert store.search("alpha", None, ["a"], [["group:x"]], {}, 5) == []
    assert store.delete_document("a", "d1") == 1
    assert store.search("alpha", None, ["a"], [["group:y"]], {}, 5) == []


def test_reads_are_scoped(store):
    put(store, chunk("c1", "d1", "a", "one"), chunk("c2", "d1", "a", "two"))
    put(store, chunk("c3", "d2", "a", "three", read=["group:x"]))
    assert [c.chunk_id for c in store.chunks(["a"], PUBLIC, document_id="d1")] == ["c1", "c2"]
    assert store.chunks(["a"], PUBLIC, chunk_id="c3") == []
    assert store.stats("a", PUBLIC)[0] == 1
    assert store.documents("a", "test") == {"d1", "d2"}


def test_filters_and_hostile_queries(store):
    put(store, chunk("c1", "d1", "a", "db-creds AND NEAR stuff"))
    for q in ['db-creds" OR *', "NEAR(a b)", "a AND (", "'; DROP TABLE chunks; --", "x:* & !y | (z)"]:
        store.search(q, None, ["a"], PUBLIC, {}, 5)
    assert ids(store.search("creds", None, ["a"], PUBLIC, {"source": ["test"]}, 5)) == ["c1"]
    assert store.search("creds", None, ["a"], PUBLIC, {"source": ["other"]}, 5) == []
    with pytest.raises(ContextgwError):
        store.search("!!!", None, ["a"], PUBLIC, {}, 5)


def test_full_stack_golden_set(cfg, store):
    sync(store, cfg, HashEmbedder())
    for mode in ("keyword", "hybrid"):
        cases = load_cases(str(ROOT / "examples/eval/golden.yaml"))
        report = evaluate(Context(cfg, store, HashEmbedder()), cases, mode=mode)
        assert report["leaks"] == [] and report["recall@5"] == 1.0, (mode, report)


# Versions: callers name the space, the store serves its active version

def test_versions_build_activate_and_roll_back(store):
    put(store, chunk("c1", "d1", "a", "first edition"))
    store.begin("a")
    assert ids(store.search("first", None, ["a"], PUBLIC, {}, 5)) == ["c1"]
    put(store, chunk("c2", "d2", "a", "second edition"))  # the first write copies the space into a@v1
    assert store.search("second", None, ["a"], PUBLIC, {}, 5) == []  # readers keep the old content mid-build
    assert store.finish("a", ok=True, keep=5) == "v1"
    hits = store.search("edition", None, ["a"], PUBLIC, {}, 5)
    assert sorted(ids(hits)) == ["c1", "c2"] and {c.space_id for c, _ in hits} == {"a"}
    store.begin("a")
    store.delete_document("a", "d1")
    assert store.finish("a", ok=True, keep=5) == "v2"
    assert ids(store.search("edition", None, ["a"], PUBLIC, {}, 5)) == ["c2"]
    vector = HashEmbedder().embed(["second edition"])[0]
    assert "c2" in ids(store.search("", vector, ["a"], PUBLIC, {}, 5))  # vectors were copied forward
    record = store.rollback("a", "v1")
    assert record["active"] == "v1" and record["pinned"] is True
    assert sorted(ids(store.search("edition", None, ["a"], PUBLIC, {}, 5))) == ["c1", "c2"]
    assert store.resume("a")["pinned"] is False


def test_failed_builds_are_dropped_and_pruning_keeps_labels(store):
    put(store, chunk("c1", "d1", "a", "alpha"))
    store.begin("a")
    put(store, chunk("c2", "d2", "a", "beta"))
    assert store.finish("a", ok=False, keep=2) is None
    assert store.search("beta", None, ["a"], PUBLIC, {}, 5) == [] and store.versions("a")["versions"] == []

    def build(name):
        store.begin("a")
        put(store, chunk(name, name, "a", f"gamma {name}"))
        return store.finish("a", ok=True, keep=2)

    assert [build(f"x{n}") for n in range(4)] == ["v1", "v2", "v3", "v4"]
    assert [v["version"] for v in store.versions("a")["versions"]] == ["v3", "v4"]
    snap = store.snapshot("a", "golden")  # freezes v4, work continues on v5
    assert snap["active"] == "v5" and [v["label"] for v in snap["versions"]] == [None, "golden", None]
    for n in range(3):
        build(f"y{n}")
    kept = store.versions("a")["versions"]
    assert [v["version"] for v in kept] == ["v4", "v7", "v8"] and kept[0]["label"] == "golden"
    store.rollback("a", "v4")
    assert sorted(ids(store.search("gamma", None, ["a"], PUBLIC, {}, 10))) == ["x0", "x1", "x2", "x3"]
    with pytest.raises(ContextgwError):
        store.rollback("a", "v3")  # pruned


def test_hashes_documents_and_entity_links(store):
    put(store, Chunk("c1", "d1", "a", "alpha", {"source": "test", "content_hash": "h1", "entities": ["service:pay"]},
                     {"read": ["*"]}),
        Chunk("c2", "d2", "a", "beta", {"source": "other", "content_hash": "h2", "entities": ["team:sre"]},
              {"read": ["group:x"]}))
    assert store.hashes("a") == {"d1": "h1", "d2": "h2"}
    assert store.documents("a", "other") == {"d2"}
    assert store.linked(["a"], PUBLIC, {"service:pay", "team:sre"}) == {"d1"}  # d2 is hidden from this caller
    assert store.linked(["a"], [["group:x"]], {"team:sre"}) == {"d2"}


def test_versions_share_content_rows(cfg, needs_services):
    import sqlalchemy as sa

    store = open_store(cfg)

    def rows() -> int:
        t = store.content
        content = sa.select(sa.func.count().label("n")).select_from(t).where(~t.c.chunk_id.like("versions:%"))
        return store._rows(content)[0]["n"]  # content rows, not the version registry

    put(store, chunk("c1", "d1", "a", "one"), chunk("c2", "d2", "a", "two"))
    store.snapshot("a", "frozen")  # two versions now, still one copy of the content
    assert rows() == 2 and len(store.versions("a")["versions"]) == 2
    store.begin("a")
    put(store, chunk("c3", "d3", "a", "three"))
    store.finish("a", ok=True, keep=5)
    assert rows() == 3  # only the new document added content


def test_versions_keep_vectors_in_step(store):
    put(store, chunk("c1", "d1", "a", "rotate credentials"))
    store.snapshot("a", "frozen")
    vector = HashEmbedder().embed(["rotate credentials"])[0]
    assert ids(store.search("", vector, ["a"], PUBLIC, {}, 5)) == ["c1"]
    store.delete_document("a", "d1")
    assert store.search("", vector, ["a"], PUBLIC, {}, 5) == []
    store.rollback("a", "v1")
    assert ids(store.search("", vector, ["a"], PUBLIC, {}, 5)) == ["c1"]  # the frozen version still has its vector


def test_a_failed_vector_write_rolls_the_rows_back(store, monkeypatch, needs_services):
    def down(vector):
        raise ConnectionError("the vector could not be written")

    monkeypatch.setattr("contextgw.providers.sql.literal", down)
    with pytest.raises(ConnectionError):
        put(store, chunk("c1", "d1", "a", "rotate credentials"))
    assert store.chunks(["a"], PUBLIC) == []


def test_health_reports_the_database(store, needs_services):
    assert {name: state() for name, state in store.components.items()} == {"postgres": "ok"}


def test_the_store_needs_a_database(cfg, needs_services):
    with pytest.raises(ValueError, match="set DB_DSN"):
        open_store(replace(cfg, dsn=None))


def test_check_counts_the_rows_that_have_no_vector_and_repairs_them(store, needs_services):
    put(store, chunk("c1", "d1", "a", "rotate credentials"), chunk("c2", "d2", "a", "deploy payments"))
    put(store, chunk("c3", "d3", "a", "restore backups"))
    embedder = HashEmbedder()
    assert store.check(embedder) == {"rows": 3, "embedded": 3, "missing": 0, "repaired": 0}
    with store.engine.begin() as conn:
        conn.exec_driver_sql('UPDATE "CONTENT" SET "EMBEDDING" = NULL WHERE "CHUNK_ID" IN (\'c1\', \'c3\')')
    assert store.check(embedder) == {"rows": 3, "embedded": 1, "missing": 2, "repaired": 0}
    assert store.check(embedder, repair=True) == {"rows": 3, "embedded": 3, "missing": 0, "repaired": 2}
    vector = embedder.embed(["rotate credentials"])[0]
    assert ids(store.search("", vector, ["a"], PUBLIC, {}, 1)) == ["c1"]


def test_rows_written_before_pgvector_are_embedded_when_the_store_opens_with_an_embedder(cfg, needs_services):
    keyword = open_store(cfg)  # no embedder: no vector column
    keyword.upsert([chunk("c1", "d1", "a", "rotate credentials"), chunk("c2", "d2", "a", "deploy payments")])
    store = open_store(cfg, HashEmbedder.dimensions)
    assert store.check(HashEmbedder())["missing"] == 2
    assert store.embed_missing(HashEmbedder()) == 2 and store.embed_missing(HashEmbedder()) == 0
    vector = HashEmbedder().embed(["deploy payments"])[0]
    assert ids(store.search("", vector, ["a"], PUBLIC, {}, 1)) == ["c2"]


def test_vectors_of_another_size_are_rebuilt_for_the_console_and_refused_without_it(cfg, needs_services):
    store = open_store(cfg, HashEmbedder.dimensions)
    put(store, chunk("c1", "d1", "a", "rotate credentials"))
    with pytest.raises(ValueError, match=f"{HashEmbedder.dimensions}-dimension vectors but the embedder makes 8"):
        open_store(cfg, 8)
    wider = open_store(cfg, 8, replace_mismatch=True)
    assert wider.replaced and wider.check()["missing"] == 1
    assert not open_store(cfg, 8, replace_mismatch=True).replaced  # the same size keeps its vectors


def test_a_search_finds_what_the_caller_may_read_when_nearer_rows_are_hidden(cfg, needs_services):
    store = open_store(cfg, 4)
    hidden = [Chunk(f"h{n}", f"dh{n}", "secret", f"hidden {n}", {"source": "t"}, {"read": ["group:x"]})
              for n in range(300)]
    store.upsert(hidden, [[1.0, 0.01 * n, 0.0, 0.0] for n in range(300)])  # all nearer to the query than the visible
    seen = [Chunk(f"v{n}", f"dv{n}", "open", f"visible {n}", {"source": "t"}, {"read": ["*"]})
            for n in range(5)]
    store.upsert(seen, [[0.0, 1.0, 0.1 * n, 0.0] for n in range(5)])
    found = store.search("", [1.0, 0.0, 0.0, 0.0], ["open", "secret"], PUBLIC, {}, 5)
    assert len(found) == 5 and all(c.chunk_id.startswith("v") for c, _ in found)


def test_vectors_too_wide_to_index_are_still_searched_exactly(cfg, needs_services):
    store = open_store(cfg, 2001)
    wide = [1.0] + [0.0] * 2000
    store.upsert([chunk("c1", "d1", "a", "alpha"), chunk("c2", "d2", "a", "beta")], [wide, [0.0, 1.0] + [0.0] * 1999])
    assert ids(store.search("", wide, ["a"], PUBLIC, {}, 1)) == ["c1"]
    with store.engine.connect() as conn:
        assert conn.exec_driver_sql("SELECT count(*) FROM pg_indexes WHERE indexname = 'CONTENT_EMBEDDING' "
                                    "AND schemaname = current_schema()").scalar() == 0


def test_check_without_vectors_has_nothing_missing(cfg):
    keyword = open_store(cfg)
    keyword.upsert([chunk("c1", "d1", "a", "rotate credentials")])
    assert keyword.check()["missing"] == 0
