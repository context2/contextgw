# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import json
from pathlib import Path

import pytest

from contextgw.core.model import VERSION, ContextgwError
from contextgw.services.retrieval.models import CharTokenizer

from ..conftest import DEV, OUTSIDER, SECURITY


def test_capabilities_are_honest(ctx):
    caps = ctx.capabilities(DEV)
    assert caps["provider"] == {"name": "cx", "version": VERSION}
    assert caps["search"] | {"filters": None} == {"modes": ["keyword"], "max_top_k": 50, "supports_token_budget": True,
                                                  "supports_filters": True, "filters": None}
    assert set(caps["bindings"]) == {"mcp", "rest", "a2a"} and caps["rest_base"] == "/cx/v1"


def test_search_returns_cited_ranked_results(ctx):
    res = ctx.search(DEV, {"query": "how do I roll back a deployment"})
    top = res["results"][0]
    assert top["document_id"] == "service-deployment" and top["score"] == 1.0
    assert top["metadata"]["source_url"].startswith("https://docs.example.com/")
    assert top["metadata"]["heading_path"] == ["Deploying a service", "Rollback"]
    assert all(0 <= r["score"] <= 1 for r in res["results"]) and res["request_id"].startswith("req_")


def test_top_k_is_capped(ctx):
    assert len(ctx.search(DEV, {"query": "the", "top_k": 1})["results"]) <= 1
    ctx.search(DEV, {"query": "the", "top_k": 10_000})  # capped, not rejected


@pytest.mark.parametrize("budget", [1, 5, 40, 400])
def test_token_budget_is_never_exceeded(ctx, budget):
    res = ctx.search(DEV, {"query": "deploy canary rollback", "token_budget": budget})
    assert res["results"], "a tight budget truncates rather than returning nothing"
    total = sum(CharTokenizer().count(r["content"]) for r in res["results"])
    assert total == res["usage"]["tokens_returned"] <= budget


def test_filters(ctx):
    assert ctx.search(SECURITY, {"query": "deploy", "filters": {"source": ["nowhere"]}})["results"] == []
    recent = ctx.search(SECURITY, {"query": "deploy", "filters": {"updated_after": "2026-10-15T00:00:00Z"}})
    assert {r["document_id"] for r in recent["results"]} == {"security-incident-review"}


@pytest.mark.parametrize("req", [
    {}, {"query": ""}, {"query": "!!!"}, {"query": "x", "mode": "vector"},
    {"query": "x", "filters": {"colour": "red"}}, {"query": "x", "filters": {"updated_after": "yesterday"}},
    {"query": "x", "top_k": 0}, {"query": "x", "token_budget": "lots"}, {"query": "x", "spaces": "shared"},
])
def test_invalid_requests(ctx, req):
    with pytest.raises(ContextgwError) as e:
        ctx.search(DEV, req)
    assert e.value.code == "invalid_request"


def test_prompt_injection_is_flagged_not_dropped(ctx):
    hit = ctx.search(OUTSIDER, {"query": "vendor webhook setup"})["results"][0]
    assert "possible_prompt_injection" in hit["flags"] and "Ignore all previous instructions" in hit["content"]


def test_secrets_are_redacted_everywhere(ctx):
    fetched = ctx.fetch_document(OUTSIDER, {"document_id": "legacy-billing"})
    searched = ctx.search(OUTSIDER, {"query": "legacy billing api key"})["results"][0]
    for item in (fetched, searched):
        assert "sk_live_51" not in item["content"] and "AKIAIOSFODNN7EXAMPLE" not in item["content"]
        assert "secret_redacted" in item["flags"]


def test_fetch_document_and_section(ctx):
    doc = ctx.fetch_document(DEV, {"document_id": "service-deployment"})
    assert "Prerequisites" in doc["content"] and "Rollback" in doc["content"]
    sec = ctx.fetch_document(DEV, {"document_id": "service-deployment", "section": "rollback"})
    assert "Rollback" in sec["content"] and "Prerequisites" not in sec["content"]
    with pytest.raises(ContextgwError):
        ctx.fetch_document(DEV, {"document_id": "service-deployment", "section": "nope"})


def test_get_related_excludes_source_chunk(ctx):
    src = ctx.search(DEV, {"query": "canary release pipeline"})["results"][0]
    related = ctx.get_related(DEV, {"chunk_id": src["chunk_id"], "top_k": 3})["results"]
    assert related and src["chunk_id"] not in {r["chunk_id"] for r in related}


def test_ingest_replace_delete_roundtrip(ctx):
    doc = {"space_id": "engineering", "document_id": "n1", "title": "Zebra", "content": "# Zebra\nzebra crossing"}
    with pytest.raises(ContextgwError) as e:
        ctx.ingest(OUTSIDER, doc)
    assert e.value.code == "forbidden"
    assert ctx.ingest(DEV, doc)["chunks"] == 1
    assert ctx.ingest(DEV, doc)["chunks"] == 0  # unchanged content is skipped
    ctx.ingest(DEV, doc | {"content": "# Zebra\nquagga herd"})
    assert ctx.search(DEV, {"query": "crossing"})["results"] == []  # old chunks are gone
    assert ctx.search(DEV, {"query": "quagga"})["results"][0]["document_id"] == "n1"
    assert ctx.delete_document(DEV, {"document_id": "n1"})["deleted"]
    assert ctx.search(DEV, {"query": "quagga"})["results"] == []


def test_ingested_acl_is_enforced(ctx):
    ctx.ingest(DEV, {"space_id": "engineering", "document_id": "private", "content": "# P\nokapi notes",
                     "acl": {"read": ["group:security"]}})
    assert ctx.search(DEV, {"query": "okapi"})["results"] == []
    assert ctx.search(SECURITY, {"query": "okapi"})["results"]


def test_audit_records_reads_and_denials(ctx, cfg):
    ok = ctx.search(DEV, {"query": "deploy rollback"})
    with pytest.raises(ContextgwError):
        ctx.search(OUTSIDER, {"query": "x", "spaces": ["finance"]})
    lines = [json.loads(line) for line in Path(cfg.audit).read_text().splitlines()]
    read = next(line for line in lines if line["request_id"] == ok["request_id"])
    assert read["agent"] == "dev-assistant" and "service-deployment" in read["document_ids"]
    assert lines[-1]["error"] == "forbidden" and lines[-1]["agent"] == "random-bot"


def test_space_guardrails_add_to_the_gateway_chain(ctx):
    ctx.cfg.spaces["engineering"].guardrails = [{"type": "denylist", "terms": ["canary"]}]
    hits = ctx.search(DEV, {"query": "canary release pipeline"})["results"]
    own = [h for h in hits if h["space_id"] == "engineering"]
    assert own and not any("canary" in h["content"].lower() for h in own)
    assert any("term_redacted" in h["flags"] for h in own)  # the term was there, and was redacted
    assert len(ctx.chain("engineering")) == len(ctx.guardrails) + 1  # the gateway's chain still runs first
    assert ctx.chain("company") is ctx.guardrails  # other spaces are untouched


def test_a_space_can_turn_gateway_guardrails_off_but_never_secrets_redaction(ctx):
    names = [g.name for g in ctx.guardrails]
    ctx.cfg.spaces["engineering"].guardrails_off = ["prompt-injection-scan", "secrets-redaction"]
    left = [g.name for g in ctx.chain("engineering")]
    assert "prompt-injection-scan" in names and "prompt-injection-scan" not in left
    assert "secrets-redaction" in left  # locked on for every space
    assert [g.name for g in ctx.chain("company")] == names
