# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Every plug point: built-ins, third-party "module:Class" specs, and config-driven selection."""
import json
import threading
from dataclasses import replace
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from contextgw.core import plugins
from contextgw.core.model import ContextgwError, Principal, SourceDocument
from contextgw.db.crud import open_store
from contextgw.guardrails.authorization import OpaPolicy
from contextgw.providers.files import FilesConnector
from contextgw.services.context import Context
from contextgw.services.ingest.chunkers import CodeChunker, WholeChunker
from contextgw.services.ingest.parsers import HtmlParser, TextParser
from contextgw.services.ingest.pipeline import Pipeline, sync
from modules.confluence import ConfluenceConnector
from modules.github import GitHubConnector

from ..conftest import DEV, OUTSIDER

ADMIN = Principal("ops-bot", None, ("group:admins",))


def doc(content: bytes, content_type="text/plain", title="T", **meta):
    return SourceDocument("d", title, content, content_type, {"read": ["*"]}, meta, "h")


class ReverseReranker:
    """A third-party plugin loaded by dotted path: reverses the order it is given."""

    def __init__(self, label: str = "x"):
        self.label = label

    def rerank(self, query, candidates, top_k):
        return [(c, 1.0) for c in reversed(candidates)][:top_k]


# Registry

def test_registry_loads_builtins_and_dotted_paths():
    assert type(plugins.load("chunker", "whole")).__name__ == "WholeChunker"
    spec = {"type": "tests.test_services.test_plugins:ReverseReranker", "label": "y"}
    assert plugins.load("reranker", spec).label == "y"
    assert plugins.load("reranker", None) is None
    with pytest.raises(ValueError, match="unknown chunker"):
        plugins.load("chunker", "nope")


# Connectors

def test_files_connector_walks_folders_and_types(tmp_path):
    (tmp_path / "guides").mkdir()
    (tmp_path / "guides" / "deploy.md").write_text("# Deploy\nship it")
    (tmp_path / "notes.txt").write_text("plain notes")
    (tmp_path / "page.html").write_text("<h1>Page</h1><p>hello</p>")
    (tmp_path / "image.png").write_bytes(b"\x89PNG")
    docs = {d.document_id: d for d in FilesConnector(str(tmp_path), acl={"read": ["group:x"]}).list_changes()}
    assert set(docs) == {"guides/deploy", "notes", "page"}
    assert docs["page"].content_type == "text/html" and docs["notes"].acl == {"read": ["group:x"]}


def test_github_connector_lists_tree_and_downloads(monkeypatch):
    gh = GitHubConnector("acme/docs", path="docs", acl={"read": ["group:eng"]})
    responses = {
        "https://api.github.com/repos/acme/docs/git/trees/main?recursive=1": json.dumps({"tree": [
            {"path": "docs/setup.md", "type": "blob", "sha": "s1"},
            {"path": "docs/logo.png", "type": "blob", "sha": "s2"},
            {"path": "src/app.md", "type": "blob", "sha": "s3"}]}).encode(),
        "https://raw.githubusercontent.com/acme/docs/main/docs/setup.md": b"# Setup\ninstall it"}
    monkeypatch.setattr(gh, "fetch", responses.__getitem__)
    [d] = list(gh.list_changes())
    assert (d.document_id, d.content_hash, d.acl) == ("acme/docs/docs/setup", "s1", {"read": ["group:eng"]})
    assert d.metadata["source_url"] == "https://github.com/acme/docs/blob/main/docs/setup.md"


def test_confluence_connector_maps_page_restrictions(monkeypatch):
    page = lambda pid, groups: {  # noqa: E731
        "id": pid, "title": f"Page {pid}", "body": {"storage": {"value": "<h1>H</h1><p>body</p>"}},
        "version": {"when": "2026-11-01T00:00:00Z"}, "_links": {"webui": f"/pages/{pid}"},
        "restrictions": {"read": {"restrictions": {"group": {"results": [{"name": g} for g in groups]},
                                                   "user": {"results": []}}}}}
    first = {"results": [page("1", ["finance"])], "_links": {"next": "/rest/api/content?next"}}
    second = {"results": [page("2", [])], "_links": {}}
    cf = ConfluenceConnector("https://wiki.example.com", "ENG", acl={"read": ["group:eng"]})
    monkeypatch.setattr(cf, "fetch_json", lambda url: second if url.endswith("?next") else first)
    docs = list(cf.list_changes())
    assert [d.acl for d in docs] == [{"read": ["group:finance"]}, {"read": ["group:eng"]}]
    assert docs[0].metadata["source_url"] == "https://wiki.example.com/pages/1"


# Parsers and chunkers

def test_html_parser_keeps_heading_structure():
    parsed = HtmlParser().parse(doc(b"<h1>Guide</h1><script>x()</script><h2>Install</h2><p>run <b>make</b></p>",
                                    "text/html", "Guide"))
    assert parsed["sections"] == [{"heading_path": ["Guide", "Install"], "text": "run **make**"}]


def test_code_chunker_splits_by_definition():
    source = b"import os\n\ndef alpha():\n    return 1\n\nclass Beta:\n    pass\n"
    chunks = CodeChunker().chunk(TextParser().parse(doc(source, "text/x-code", "app.py")), doc(source), "s")
    assert [c.metadata["heading_path"][-1] for c in chunks] == ["import os", "def alpha():", "class Beta:"]


def test_whole_chunker_keeps_a_ticket_together():
    parsed = {"title": "BUG-1", "sections": [{"heading_path": ["BUG-1"], "text": "steps"},
                                             {"heading_path": ["BUG-1", "Comments"], "text": "fixed"}]}
    [chunk] = WholeChunker().chunk(parsed, doc(b""), "s")
    assert chunk.text == "BUG-1\n\nsteps\n\nfixed"


# Pipeline robustness

class Broken:
    name = "files"

    def list_changes(self):
        raise ConnectionError("source down")


def test_failed_connector_does_not_delete_documents(cfg, monkeypatch):
    store = open_store(cfg)
    pipeline = Pipeline(cfg, store)
    pipeline.sync()
    before = store.documents("company", "files")
    monkeypatch.setattr(pipeline, "connectors", lambda space, missing=None: [Broken()])
    pipeline.sync()
    assert store.documents("company", "files") == before


def test_changing_the_chunker_reindexes(cfg):
    store = open_store(cfg)
    Pipeline(cfg, store).sync()
    whole = replace(cfg, spaces={k: replace(s, chunker="whole") for k, s in cfg.spaces.items()})
    assert Pipeline(whole, store).sync() > 0
    assert len(store.chunks(["engineering"], [["*"]], document_id="service-deployment")) == 1


# Serving plug points

def test_configured_guardrails_apply(cfg):
    ctx = Context(replace(cfg, guardrails=["pii-redaction"]), open_store(cfg))
    ctx.pipeline.sync()
    ctx.ingest(DEV, {"space_id": "engineering", "document_id": "contact", "content": "# Contact\nmail ops@example.com"})
    hit = ctx.search(DEV, {"query": "contact mail"})["results"][0]
    assert "ops@example.com" not in hit["content"] and hit["flags"] == ["pii_redacted"]


def test_reranker_plugin_reorders(cfg):
    plain = Context(cfg, open_store(cfg))
    plain.pipeline.sync()
    reranked = Context(replace(cfg, reranker="tests.test_services.test_plugins:ReverseReranker"), plain.store)
    query = {"query": "deploy rollback canary", "top_k": 3}
    pool = plain.store.search("deploy rollback canary", None, plain.readable(DEV), DEV.sets(), {}, 13)
    first = reranked.search(DEV, query)["results"][0]["chunk_id"]
    assert len(pool) > 3 and first == pool[-1][0].chunk_id  # the reranker saw the whole pool


def test_rate_limit_per_agent(cfg):
    ctx = Context(replace(cfg, rate_per_minute=2), open_store(cfg))
    ctx.list_spaces(DEV)
    ctx.list_spaces(DEV)
    ctx.list_spaces(OUTSIDER)  # separate budget
    with pytest.raises(ContextgwError) as e:
        ctx.list_spaces(DEV)
    assert e.value.code == "rate_limited" and e.value.status == 429


def test_admin_sync_requires_admin(cfg):
    ctx = Context(replace(cfg, admin=["group:admins"]), open_store(cfg))
    with pytest.raises(ContextgwError):
        ctx.sync(DEV)
    assert ctx.sync(ADMIN)["chunks"] > 0


@pytest.fixture
def opa():
    """A stand-in OPA decision endpoint: engineering only for group:engineering; no writes."""
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            given = json.loads(self.rfile.read(int(self.headers["Content-Length"])))["input"]
            engineer = given["space"] == "engineering" and "group:engineering" in given["groups"]
            allowed = given["action"] == "read" and (given["space"] == "company" or engineer)
            body = json.dumps({"result": allowed}).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}/v1/data/contextgw/allow"
    server.shutdown()


def test_opa_policy_decides_spaces(cfg, opa):
    ctx = Context(replace(cfg, policy={"type": "opa", "url": opa}), open_store(cfg))
    assert ctx.readable(DEV) == ["engineering", "company"]
    assert ctx.readable(OUTSIDER) == ["company"]
    with pytest.raises(ContextgwError):
        ctx.ingest(DEV, {"space_id": "engineering", "document_id": "x", "content": "# X\ny"})


def test_opa_unreachable_fails_closed():
    assert OpaPolicy("http://127.0.0.1:1/v1/data/allow", timeout=0.2).allows(DEV, "company", "read") is False


# Optional integrations

@pytest.mark.skipif(not __import__("importlib").util.find_spec("tiktoken"), reason="tiktoken not installed")
def test_tiktoken_budgets_are_exact(cfg):
    ctx = Context(replace(cfg, tokenizer={"type": "tiktoken"}), open_store(cfg))
    ctx.pipeline.sync()
    res = ctx.search(DEV, {"query": "deploy canary rollback", "token_budget": 7})
    assert res["usage"]["tokens_returned"] == sum(ctx.tokens.count(r["content"]) for r in res["results"]) <= 7


@pytest.mark.skipif(not __import__("os").environ.get("VALKEY_URL"), reason="set VALKEY_URL")
def test_rate_limit_is_shared_across_replicas(cfg):
    import os
    import uuid

    shared = replace(cfg, rate_per_minute=2, rate_store=os.environ["VALKEY_URL"])
    agent = Principal(f"bot-{uuid.uuid4().hex[:6]}")
    first, second = Context(shared, open_store(cfg)), Context(shared, open_store(cfg))
    first.list_spaces(agent)
    second.list_spaces(agent)
    with pytest.raises(ContextgwError, match="per minute"):
        first.list_spaces(agent)
    assert second.usage(agent)["requests_today"] == 3


@pytest.mark.skipif(not __import__("importlib").util.find_spec("opentelemetry.sdk"), reason="otel not installed")
def test_operations_emit_spans(ctx):
    from opentelemetry import trace
    from opentelemetry.sdk.trace import TracerProvider
    from opentelemetry.sdk.trace.export import SimpleSpanProcessor
    from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

    import contextgw.extensions.telemetry as telemetry

    exporter, provider = InMemorySpanExporter(), TracerProvider()
    provider.add_span_processor(SimpleSpanProcessor(exporter))
    telemetry._tracer = provider.get_tracer("contextgw")
    try:
        ctx.search(DEV, {"query": "deploy"})
    finally:
        telemetry._tracer = trace.get_tracer("contextgw")
    finished = {s.name: s for s in exporter.get_finished_spans()}
    span = finished["contextgw.search"]
    assert span.attributes["agent"] == "dev-assistant"
    assert finished["contextgw.store.keyword"].parent.span_id == span.context.span_id  # a child span


# Marketplace modules

def test_every_connector_but_folders_and_uploads_is_a_marketplace_module():
    connectors = set(plugins.BUILTIN["connector"])
    in_modules = {name for kind, name in plugins.MARKETPLACE if kind == "connector"}
    assert in_modules == connectors - {"files", "upload"}
    assert all(plugins.BUILTIN["connector"][name].startswith("modules.") for name in in_modules)


def test_an_uninstalled_module_says_what_to_install(monkeypatch):
    real = plugins.importlib.import_module

    def without_modules(name, *args):
        if name.startswith("modules."):
            raise ModuleNotFoundError(f"No module named {name!r}", name=name)
        return real(name, *args)

    monkeypatch.setattr(plugins.importlib, "import_module", without_modules)
    with pytest.raises(plugins.NotInstalled, match="'google-drive' module; install it from the marketplace"):
        plugins.load("connector", {"type": "google-drive", "folder": "f", "token": "t"})


def test_a_missing_module_fails_its_source_without_deleting_or_blocking_others(cfg, monkeypatch):
    store = open_store(cfg)
    pipeline = Pipeline(cfg, store)
    pipeline.sync()
    before = store.documents("company", "files")
    spaces = {**cfg.spaces, "company": replace(cfg.spaces["company"], connectors=[{"type": "notion", "token": "t"}])}
    pipeline.cfg = replace(cfg, spaces=spaces)
    load = plugins.load

    def missing(kind, spec, **context):
        if kind == "connector":
            raise plugins.NotInstalled("the connector 'notion' comes from the 'notion' module")
        return load(kind, spec, **context)

    monkeypatch.setattr(plugins, "load", missing)
    pipeline.sync()
    assert store.documents("company", "files") == before
    assert pipeline.status["company"]["failed_connectors"] == ["notion"]
    assert pipeline.status["company"]["not_installed"] == {"notion": "notion"}  # source -> the module to install
    assert pipeline.status["engineering"]["failed_connectors"] == []
    assert "not_installed" not in pipeline.status["engineering"]


@pytest.mark.skipif(not __import__("os").environ.get("VALKEY_URL"), reason="set VALKEY_URL")
def test_result_cache_is_shared_across_replicas_and_cleared_on_change(cfg):
    import os

    shared = replace(cfg, cache_ttl=60, cache_store=os.environ["VALKEY_URL"])
    first, second = Context(shared, open_store(cfg)), Context(shared, open_store(cfg))
    sync(first.store, shared)
    reads = []
    for store in {id(ctx.store): ctx.store for ctx in (first, second)}.values():  # one object on the in-process store
        search = store.search
        store.search = lambda *a, search=search: reads.append(1) or search(*a)
    query = {"query": f"deploy canary rollback {os.urandom(4).hex()}"}
    answer = first.search(DEV, query)["results"]
    assert second.search(DEV, query)["results"] == answer and len(reads) == 1
    second._invalidate()
    first.search(DEV, query)
    assert len(reads) == 2


def test_result_cache_outage_is_a_miss():
    from contextgw.providers.cache import ValkeyCache

    cache = ValkeyCache("valkey://127.0.0.1:9", 60)
    generation = cache.generation()
    cache.set("k", {"v": 1}, generation)
    assert cache.get("k", generation) is None
    cache.clear()


def test_a_search_that_finishes_after_a_write_does_not_cache_its_stale_result():
    from contextgw.providers.cache import LocalCache

    cache = LocalCache(60)
    before = cache.generation()  # a search starts and reads the store
    cache.clear()  # a write lands meanwhile
    cache.set("k", {"v": "stale"}, before)
    assert cache.get("k", cache.generation()) is None
    now = cache.generation()
    cache.set("k", {"v": "fresh"}, now)
    assert cache.get("k", now) == {"v": "fresh"}


def test_a_plugin_missing_its_settings_says_which_in_plain_words():
    with pytest.raises(plugins.MissingSettings) as e:
        plugins.load("guardrail", "remote")
    assert e.value.missing == ["url"] and "url" in str(e.value) and "__init__" not in str(e.value)
    assert plugins.required("guardrail", "remote") == ["url"] and plugins.required("guardrail", "denylist") == []
