# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Platform features: admin views, forced sync, token quotas, the search cache, webhooks, highlights,
diversity, document summaries and the JSON connector."""
import hashlib
import hmac
import threading
from dataclasses import replace

import pytest

from contextgw.core.model import Chunk, ContextgwError, Principal
from contextgw.db.crud import open_store
from contextgw.db.models import mmr
from contextgw.services.context import Context
from modules.json_api import JsonConnector

from ..conftest import DEV, OUTSIDER

ADMIN = Principal("ops-bot", None, ("group:admins",))
ALICE = Principal("dev-assistant", "alice", ("group:engineering",))


def fresh(cfg, **changes) -> Context:
    ctx = Context(replace(cfg, **changes), open_store(cfg))
    ctx.pipeline.sync()
    return ctx


def test_admin_sees_sync_status_memories_and_audit(ctx):
    assert ctx.sync(ADMIN, {"force": True})["chunks"] > 0
    assert ctx.sync(ADMIN, {})["chunks"] == 0  # nothing changed since
    ctx.search(DEV, {"query": "deploy"})
    ctx.remember(ALICE, {"messages": "I am on call this week"})
    status = ctx.admin_status(ADMIN)
    spaces = {s["space_id"]: s for s in status["spaces"]}
    assert set(spaces) == set(ctx.cfg.spaces) and spaces["engineering"]["document_count"] > 0
    assert spaces["engineering"]["last_sync"]["failed_connectors"] == []
    assert status["memories"] == [{"owner": ["dev-assistant", "alice"], "count": 1}]
    records = ctx.admin_audit(ADMIN, {"agent": "dev-assistant", "op": "search"})["records"]
    assert records and all(r["op"] == "search" and r["agent"] == "dev-assistant" for r in records)
    for op in (ctx.admin_status, ctx.admin_audit):
        with pytest.raises(ContextgwError) as e:
            op(DEV, {})
        assert e.value.code == "forbidden"


def test_token_quota_is_per_agent_and_reported(cfg):
    ctx = fresh(cfg, tokens_per_day=50)
    ctx.search(DEV, {"query": "deploy rollback", "token_budget": 200})
    assert ctx.usage(DEV)["tokens_remaining"] == 0  # usage itself is never blocked
    with pytest.raises(ContextgwError, match="quota"):
        ctx.search(DEV, {"query": "deploy"})
    assert ctx.usage(OUTSIDER)["tokens_remaining"] == 50
    assert fresh(cfg).usage(DEV) == {"agent": "dev-assistant", "requests_today": 0, "rate_per_minute": None,
                                     "tokens_per_day": None}


def test_an_agents_own_token_limit_overrides_the_default(cfg):
    ctx = fresh(cfg, tokens_per_day=50, agent_tokens_per_day={"random-bot": 0, "sec-assistant": 7})
    assert ctx.usage(DEV)["tokens_per_day"] == 50
    assert ctx.usage(OUTSIDER)["tokens_per_day"] is None  # 0: no limit, whatever the default
    assert ctx.limiter.daily("sec-assistant").amount == 7
    unlimited = fresh(cfg)
    assert unlimited.limiter.daily("dev-assistant") is None  # no limit by default


def test_an_agents_own_request_rate_overrides_the_default(cfg):
    ctx = fresh(cfg, rate_per_minute=100, agent_rate_per_minute={"dev-assistant": 1, "random-bot": 0})
    ctx.search(DEV, {"query": "deploy"})
    with pytest.raises(ContextgwError, match="1 requests per minute"):
        ctx.search(DEV, {"query": "deploy"})
    assert ctx.usage(OUTSIDER)["rate_per_minute"] is None and ctx.limiter.rate("sec-assistant").amount == 100


def test_search_cache_is_per_caller_and_cleared_on_writes(cfg, monkeypatch):
    ctx, calls = fresh(cfg, cache_ttl=60), []
    real = ctx.store.search
    monkeypatch.setattr(ctx.store, "search", lambda *a, **k: calls.append(1) or real(*a, **k))
    first, again = ctx.search(DEV, {"query": "deploy"}), ctx.search(DEV, {"query": "deploy"})
    assert len(calls) == 1 and again["results"] == first["results"] and again["request_id"] != first["request_id"]
    ctx.search(OUTSIDER, {"query": "deploy"})  # other grants never share an entry
    assert len(calls) == 2
    ctx.ingest(DEV, {"space_id": "engineering", "document_id": "new", "content": "# Deploy\nnew steps"})
    ctx.search(DEV, {"query": "deploy"})
    assert len(calls) == 3


def test_webhooks_need_a_valid_signature(cfg, monkeypatch):
    ctx, synced = fresh(cfg, webhook_secret="s3cret"), threading.Event()
    monkeypatch.setattr(ctx.pipeline, "sync", lambda **kw: synced.set())
    body = b'{"ref": "refs/heads/main"}'
    signature = "sha256=" + hmac.new(b"s3cret", body, hashlib.sha256).hexdigest()
    assert ctx.webhook("engineering", body, signature)["accepted"] and synced.wait(2)
    for space, sig in (("engineering", "sha256=bad"), ("engineering", None), ("nope", signature)):
        with pytest.raises(ContextgwError) as e:
            ctx.webhook(space, body, sig)
        assert e.value.code == "unauthenticated"
    with pytest.raises(ContextgwError):
        fresh(cfg).webhook("engineering", body, signature)  # no secret configured: webhooks are off


def test_results_highlight_matching_words(ctx):
    top = ctx.search(DEV, {"query": "rollback deployment"})["results"][0]
    words = {top["content"][a:b].lower() for a, b in top["highlights"]}
    assert words and all(w.startswith(("rollback", "deployment")) for w in words)


def test_mmr_prefers_novel_content():
    near = [Chunk("a", "d1", "s", "canary deploy rollback steps", {}),
            Chunk("b", "d2", "s", "canary deploy rollback steps again", {}),
            Chunk("c", "d3", "s", "billing invoices", {})]
    hits = list(zip(near, (1.0, 0.95, 0.5), strict=True))
    assert [c.chunk_id for c, _ in mmr(hits, 3, 0.7)] == ["a", "c", "b"]
    assert mmr(hits, 3, 0) == hits


def test_diversity_keeps_the_best_hit_first(ctx):
    plain = ctx.search(DEV, {"query": "deploy", "top_k": 5})["results"]
    diverse = ctx.search(DEV, {"query": "deploy", "top_k": 5, "diversity": 0.9})["results"]
    assert diverse[0]["chunk_id"] == plain[0]["chunk_id"]


def test_long_documents_get_a_summary_chunk(cfg, monkeypatch):
    monkeypatch.setattr("contextgw.models.llm.chat", lambda *a, **k: "How services ship: build, canary, roll back.")
    ctx = fresh(cfg, summarizer={"type": "llm", "min_chars": 200})
    doc = ctx.fetch_document(DEV, {"document_id": "service-deployment", "section": "Summary"})
    assert "How services ship" in doc["content"]


def test_json_connector_maps_records(monkeypatch):
    jc = JsonConnector("https://api.example.com/pages", items="$.data[*]", name="wiki", acl={"read": ["group:eng"]},
                       fields={"content": "body.text", "url": "links.web"})
    record = {"id": 7, "title": "Runbook", "body": {"text": "# Runbook\nrestart it"},
              "links": {"web": "https://wiki.example.com/7"}, "updated": "2026-11-01T00:00:00Z"}
    monkeypatch.setattr(jc, "fetch_json", lambda url: {"data": [record]})
    [d] = list(jc.list_changes())
    assert (d.document_id, d.title, d.content) == ("7", "Runbook", b"# Runbook\nrestart it")
    assert d.acl == {"read": ["group:eng"]}
    assert d.metadata == {"source": "wiki", "source_url": "https://wiki.example.com/7",
                          "last_updated": "2026-11-01T00:00:00Z"}
