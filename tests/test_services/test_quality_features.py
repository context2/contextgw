# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Retrieval quality: semantic default, contextual chunks, expansion, de-duplication, follow-ups, freshness."""
import json
import threading
from dataclasses import replace
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from contextgw.core.model import Chunk, ContextgwError, Principal
from contextgw.db.crud import open_store
from contextgw.db.models import Analyzer, configure, diversify, terms
from contextgw.services.context import Context
from contextgw.services.ingest.enrich import ConversationRewriter, LeadContextualizer, LinkExtractor
from contextgw.services.retrieval.models import load_embedder

from ..conftest import DEV, OUTSIDER, SECURITY

DEPLOY = {"query": "roll back a deployment"}


def fresh(cfg, **changes) -> Context:
    ctx = Context(replace(cfg, **changes), open_store(cfg))
    ctx.pipeline.sync()
    return ctx


def push(ctx, principal, doc_id, content, **extra):
    ctx.ingest(principal, {"space_id": "engineering", "document_id": doc_id, "content": content, **extra})


@pytest.fixture(autouse=True)
def english_analyzer():
    yield
    configure("english")  # analyzers are process-wide; restore the default after each test


# 1. Semantic search by default

def test_auto_embedder_falls_back_without_models(cfg, monkeypatch):
    monkeypatch.setattr("importlib.util.find_spec", lambda name: None)
    assert load_embedder(replace(cfg, embedder="auto")) is None


@pytest.mark.skipif(not __import__("importlib").util.find_spec("sentence_transformers"),
                    reason="sentence-transformers not installed")
def test_auto_embedder_turns_on_hybrid_search(cfg):
    embedder = load_embedder(replace(cfg, embedder="auto"))
    ctx = Context(cfg, open_store(cfg), embedder)
    ctx.pipeline.sync()
    assert ctx.modes[-1] == "hybrid"
    hit = ctx.search(DEV, {"query": "undo a broken release"})["results"][0]  # no shared keywords with "Rollback"
    assert hit["document_id"] == "service-deployment"


# 2. Contextual chunks

def test_chunks_are_indexed_with_document_context(cfg):
    ctx = fresh(cfg)
    push(ctx, DEV, "payments-runbook", "# Payments service runbook\nOwned by the payments team.\n\n"
                                       "## Rollback\nRevert to the previous image and drain the queue.")
    hit = ctx.search(DEV, {"query": "payments drain queue"})["results"][0]
    assert hit["metadata"]["heading_path"][-1] == "Rollback"  # the body never says "payments"
    assert "context" not in hit["metadata"]  # indexed, never returned


def test_lead_contextualizer():
    from contextgw.core.model import SourceDocument
    doc = SourceDocument("d", "Guide", b"", "text/markdown", {"read": ["*"]}, {}, "h")
    parsed = {"sections": [{"heading_path": ["Guide"], "text": "**Intro**: the [deploy](x) pipeline ships code."}]}
    assert LeadContextualizer().context(doc, parsed, "") == "Guide. Intro : the deploy x pipeline ships code."


# 3. Neighbour expansion

def test_expand_returns_the_surrounding_section(cfg):
    ctx = fresh(cfg)
    hit = ctx.search(DEV, DEPLOY | {"top_k": 1, "expand": 1})["results"][0]
    assert hit["metadata"]["expanded"] == [2, 3] and "Watch the canary" in hit["content"]


def test_expansion_never_repeats_a_chunk(cfg):
    ctx = fresh(cfg)
    hits = ctx.search(DEV, {"query": "deploy canary rollback prerequisites", "expand": 2})["results"]
    seqs = [(h["document_id"], s) for h in hits for s in h["metadata"].get("expanded", [])]
    assert len(seqs) == len(set(seqs))


def test_expansion_respects_document_acl(cfg):
    ctx = fresh(cfg)
    hits = ctx.search(SECURITY, {"query": "leaked deploy token", "expand": 3})["results"]
    assert all(h["document_id"] != "security-incident-review" for h in ctx.search(DEV, {"query": "leaked token",
                                                                                         "expand": 3})["results"])
    assert any(h["document_id"] == "security-incident-review" for h in hits)


# 4. De-duplication and diversity

def test_near_duplicates_are_dropped():
    def c(cid, doc, text):
        return Chunk(cid, doc, "s", f"H\n\n{text}", {})
    hits = [(c("a", "d1", "rotate the vault credentials now"), 3.0),
            (c("b", "d2", "rotate the vault credentials now!"), 2.9),
            (c("c", "d1", "deploy the payments service"), 2.0),
            (c("d", "d1", "monitor error rates"), 1.0)]
    assert [x.chunk_id for x, _ in diversify(hits, 10)] == ["a", "c", "d"]
    assert [x.chunk_id for x, _ in diversify(hits, 10, per_document=1)] == ["a"]


def test_copies_of_a_document_do_not_fill_the_results(cfg):
    ctx = fresh(cfg)
    body = "# Canary\nWatch the canary for ten minutes before promoting the release."
    for i in range(4):
        push(ctx, DEV, f"copy-{i}", body)
    hits = ctx.search(DEV, {"query": "watch the canary before promoting"})["results"]
    assert sum(h["document_id"].startswith("copy-") for h in hits) == 1


def test_max_per_document(cfg):
    ctx = fresh(cfg)
    hits = ctx.search(DEV, {"query": "deploy release canary rollback", "max_per_document": 1})["results"]
    docs = [h["document_id"] for h in hits]
    assert len(docs) == len(set(docs))


# 5. Conversation-aware queries

def test_follow_up_questions_borrow_the_previous_turn():
    rewrite = ConversationRewriter().rewrite
    assert rewrite(["how do I deploy the payments service", "and how do I undo it?"]) == \
        "how do I deploy the payments service and how do I undo it?"
    assert rewrite(["first", "what is the on-call escalation policy for the platform team"]).startswith("what")


def test_augment_resolves_follow_ups(cfg):
    ctx = fresh(cfg)
    chat = {"messages": [{"role": "user", "content": "how does a service deploy through the pipeline?"},
                         {"role": "assistant", "content": "Merge to main..."},
                         {"role": "user", "content": "and how do I undo it?"}]}
    messages = ctx.augment(DEV, chat)["body"]["messages"]
    context = next(m["content"] for m in messages if m["role"] == "system")
    assert "Rollback" in context


# 6. Freshness

def test_newer_content_wins_a_tie(cfg):
    ctx = fresh(cfg)
    text = "# Escalation\nPage the incident commander on the escalation bridge."
    push(ctx, DEV, "old-escalation", text, metadata={"last_updated": "2019-01-01T00:00:00Z"})
    push(ctx, DEV, "new-escalation", text.replace("Page", "Call"), metadata={"last_updated": "2026-11-01T00:00:00Z"})
    ids = [h["document_id"] for h in ctx.search(DEV, {"query": "escalation bridge incident commander"})["results"]]
    assert ids.index("new-escalation") < ids.index("old-escalation")
    off = fresh(cfg, freshness_half_life_days=0)
    assert off.search(DEV, {"query": "escalation bridge incident commander"})["results"]


# 7. Multilingual

def test_snowball_stems_other_languages():
    pytest.importorskip("snowballstemmer", reason="the multilingual extra")
    spanish = Analyzer("snowball:spanish")
    assert spanish("desplegando despliegues")[0] == spanish("desplegar")[0]


def test_cjk_text_is_split_into_bigrams():
    assert Analyzer("simple")("部署流程") == ["部署", "署流", "流程"]


def test_spanish_search_end_to_end(cfg):
    ctx = fresh(cfg, analyzer="snowball:spanish")
    push(ctx, DEV, "despliegue", "# Despliegue\nPara revertir un despliegue, vuelve a la versión anterior.")
    assert terms("desplegando")  # analyzer active
    hit = ctx.search(DEV, {"query": "revertir despliegues"})["results"][0]
    assert hit["document_id"] == "despliegue"


def test_unknown_analyzer_is_rejected():
    with pytest.raises(ValueError):
        Analyzer("klingon")


# 8. Knowledge graph

GRAPH_DOCS = {
    "payments-service": "---\nentities: {service: payments, team: platform}\n---\n"
                        "# Payments\nSee [runbook](payments-runbook.md).",
    "payments-runbook": "---\nentities: {service: payments}\n---\n# Payments runbook\nRestart the workers.",
    "secret-review": "---\nentities: {service: payments}\nacl: {read: [group:security]}\n---\n# Review\nHidden.",
}


@pytest.fixture
def graph_cfg(cfg, tmp_path):
    folder = tmp_path / "graph"
    folder.mkdir()
    for name, text in GRAPH_DOCS.items():
        (folder / f"{name}.md").write_text(text)
    spaces = {**cfg.spaces, "engineering": replace(cfg.spaces["engineering"], path=str(folder))}
    return replace(cfg, spaces=spaces)


def test_entities_and_links_are_extracted(graph_cfg):
    ctx = fresh(graph_cfg)
    graph = ctx.graph(DEV)
    entities = {e["entity"]: e["documents"] for e in graph["entities"]}
    assert entities["service:payments"] == ["payments-runbook", "payments-service"]
    assert entities["team:platform"] == ["payments-service"]
    assert {"from": "payments-service", "to": "payments-runbook"} in graph["links"]


def test_graph_never_reveals_hidden_documents(graph_cfg):
    dev = fresh(graph_cfg).graph(DEV)
    assert all("secret-review" not in e["documents"] for e in dev["entities"])
    sec = fresh(graph_cfg).graph(SECURITY)
    assert "secret-review" in {d for e in sec["entities"] for d in e["documents"]}


def test_related_follows_the_graph(graph_cfg):
    ctx = fresh(graph_cfg)
    source = ctx.search(DEV, {"query": "payments", "spaces": ["engineering"]})["results"]
    start = next(h for h in source if h["document_id"] == "payments-service")
    related = {r["document_id"] for r in ctx.get_related(DEV, {"chunk_id": start["chunk_id"]})["results"]}
    assert "payments-runbook" in related and "secret-review" not in related


def test_wiki_and_relative_links():
    from contextgw.core.model import SourceDocument
    doc = SourceDocument("guides/deploy", "Deploy", b"", "text/markdown", {}, {"related": ["faq"]}, "h")
    parsed = {"sections": [{"heading_path": ["Deploy"], "text": "[a](../ops/oncall.md) [[glossary]] [b](tips.md#x)"}]}
    assert LinkExtractor().extract(doc, parsed)["links"] == ["faq", "glossary", "guides/tips", "ops/oncall"]


# 9. Structured data

def test_csv_rows_are_searchable(cfg):
    hit = fresh(cfg).search(DEV, {"query": "checkout service success"})["results"][0]
    assert hit["document_id"] == "release-log" and "service=checkout" in hit["content"]


def test_tables_follow_document_acls(cfg):
    ctx = fresh(cfg)
    assert [t["table"] for t in ctx.list_tables(DEV)["tables"]] == ["engineering__release_log"]
    assert ctx.list_tables(OUTSIDER)["tables"] == []
    with pytest.raises(ContextgwError, match="no such table"):
        ctx.query_table(OUTSIDER, {"sql": "SELECT * FROM engineering__release_log"})


def test_sql_answers_exact_questions(cfg):
    ctx = fresh(cfg)
    out = ctx.query_table(DEV, {"sql": "SELECT service, count(*) AS failures FROM engineering__release_log "
                                       "WHERE status = 'failed' GROUP BY service ORDER BY service"})
    assert out["columns"] == ["service", "failures"] and out["rows"] == [["payments", 1], ["search", 1]]
    assert out["sources"] == [{"space_id": "engineering", "document_id": "release-log",
                               "table": "engineering__release_log"}]


@pytest.mark.parametrize("sql", ["DELETE FROM engineering__release_log", "PRAGMA table_info(x)",
                                 "ATTACH DATABASE 'x.db' AS x", "SELECT 1; SELECT 2",
                                 "WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM r) "
                                 "SELECT count(*) FROM r"])
def test_sql_is_read_only_and_bounded(cfg, sql):
    with pytest.raises(ContextgwError):
        fresh(cfg).query_table(DEV, {"sql": sql})


def test_row_cap(cfg):
    out = fresh(cfg).query_table(DEV, {"sql": "SELECT * FROM engineering__release_log", "max_rows": 2})
    assert len(out["rows"]) == 2 and out["truncated"]


@pytest.fixture
def sql_model():
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            self.rfile.read(int(self.headers["Content-Length"]))
            answer = "```sql\nSELECT count(*) AS n FROM engineering__release_log WHERE rolled_back = 'yes'\n```"
            payload = json.dumps({"choices": [{"message": {"content": answer}}]}).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}/v1"
    server.shutdown()


def test_text_to_sql(cfg, sql_model):
    out = fresh(cfg, llm_upstream=sql_model).ask_table(DEV, {"question": "How many releases were rolled back?"})
    assert out["sql"].startswith("SELECT count(*)") and out["rows"] == [[2]]


def test_text_to_sql_needs_an_llm(cfg):
    with pytest.raises(ContextgwError, match="llm.upstream"):
        fresh(cfg).ask_table(DEV, {"question": "how many?"})


def test_text_to_sql_hides_tables_from_outsiders(cfg, sql_model):
    with pytest.raises(ContextgwError) as e:
        fresh(cfg, llm_upstream=sql_model).ask_table(Principal("random-bot"), {"question": "how many?"})
    assert e.value.code == "not_found"
