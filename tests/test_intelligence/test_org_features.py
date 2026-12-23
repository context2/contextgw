# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Intelligence per organization: a plan turns features off for its organization, and provider tokens are metered."""
import json
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from contextgw.core.model import ContextgwError
from contextgw.gateway.main import build_app
from contextgw.tenancy.control import plan_checked

from ..test_tenancy.conftest import ACME, GLOBEX, control_token, customers
from .conftest import context, reply, typesafe

NO_RERANK = plan_checked({"id": "basic", "features": {"intelligence_features": {"rerank": False}}})
NO_SCORING = plan_checked({"id": "free", "features": {"intelligence_features": {"retrieval_scoring": False}}})


@pytest.fixture
def tcfg(cfg):
    return customers(cfg)


@pytest.fixture
def orgs_ctx(tcfg):
    cfg = replace(tcfg, intelligence_enabled=True, intelligence_cache_ttl=0, intelligence_features={"rerank": True})
    ctx = context(cfg)
    ctx.tenancy.connect("plane", None)
    return ctx


def counting(calls: list):
    def handler(request):
        names = list(json.loads(request.content)["questions"])
        calls.append(len(names))
        return reply({n: {"type": "noul", "noul": 0.5} for n in names}, tokens=7)
    return typesafe(handler)


def test_an_organization_whose_plan_turns_rerank_off_gets_no_rerank_call(orgs_ctx):
    ctx = orgs_ctx
    ctx.tenancy.put(replace(ctx.cfg.orgs["acme"], plan=NO_RERANK))
    calls: list = []
    ctx.intelligence.engine.provider = counting(calls)
    assert len(ctx.search(ACME, {"query": "onboarding", "top_k": 5})["results"]) >= 2
    assert calls == []  # acme's plan says no
    ctx.search(GLOBEX, {"query": "onboarding", "top_k": 5})
    assert calls  # globex has no such plan, so the gateway's switch decides


def test_a_required_feature_the_plan_turns_off_is_refused_with_plan_required(orgs_ctx):
    ctx = orgs_ctx
    ctx.tenancy.put(replace(ctx.cfg.orgs["acme"], plan=NO_SCORING))
    with pytest.raises(ContextgwError) as e:
        ctx.intelligence_score(ACME, {"query": "onboarding", "candidates": [{"id": "a", "text": "onboarding"}]})
    assert e.value.code == "plan_required" and e.value.status == 402 and "retrieval_scoring" in e.value.message
    assert ctx.intelligence_score(GLOBEX, {"query": "onboarding",
                                           "candidates": [{"id": "a", "text": "onboarding"}]})["decision_id"]


def test_intelligence_off_in_the_plan_turns_every_feature_off(orgs_ctx):
    ctx = orgs_ctx
    ctx.tenancy.put(replace(ctx.cfg.orgs["acme"], plan=plan_checked({"id": "free",
                                                                     "features": {"intelligence": False}})))
    assert ctx.intelligence.engine.on("rerank", ACME) is False and ctx.intelligence.engine.on("rerank", GLOBEX)


def test_decisions_carry_the_organization_and_meter_its_provider_tokens(orgs_ctx):
    ctx = orgs_ctx
    calls: list = []
    ctx.intelligence.engine.provider = counting(calls)
    ctx.search(GLOBEX, {"query": "onboarding", "top_k": 5})
    assert calls
    [latest] = ctx.intelligence.engine.store.decisions(limit=1)
    assert latest["org"] == "globex"
    assert ctx.tenancy.meter.used("globex", "intelligence_tokens") == 7 * len(calls)
    assert ctx.tenancy.meter.used("acme", "intelligence_tokens") == 0
    rows = ctx.tenancy.meter.rows(org="globex")
    assert rows and rows[-1]["counts"]["intelligence_tokens"] == 7 * len(calls)


def test_a_plain_install_ignores_plan_switches(tcfg):
    cfg = replace(tcfg, intelligence_enabled=True, intelligence_features={"rerank": True})
    ctx = context(cfg)
    ctx.tenancy.put(replace(ctx.cfg.orgs["acme"], plan=NO_RERANK))
    assert ctx.intelligence.engine.on("rerank", ACME) is True  # plans apply once a control plane connects


def test_the_control_plane_reads_the_provider_and_sets_features_and_policies(tcfg):
    cfg = replace(tcfg, intelligence_enabled=True, intelligence_provider={"type": "rules"})
    with TestClient(build_app(cfg)) as c:
        c.headers["Authorization"] = f"Bearer {control_token()}"
        c.post("/cx/v1/control/connect", json={"name": "plane"})
        got = c.get("/cx/v1/control/intelligence").json()
        assert got["enabled"] is True and got["provider"]["type"] == "rules" and "rerank" in got["opt_in"]
        assert got["settings"]["max_candidates"] == cfg.intelligence_max_candidates and got["policy_version"]
        changed = c.put("/cx/v1/control/intelligence/features", json={"features": {"rerank": True}}).json()
        assert changed["features"]["rerank"] is True
        assert c.get("/cx/v1/control/intelligence").json()["features"]["rerank"] is True
        assert c.put("/cx/v1/control/intelligence/features", json={"features": {"nope": True}}).status_code == 400
        first = c.put("/cx/v1/control/intelligence/policies", json={"policies": {"context_routing": {
            "threshold": 0.75}}}).json()
        again = c.put("/cx/v1/control/intelligence/policies", json={"policies": {"context_routing": {
            "threshold": 0.75}}}).json()
        assert first["version"] == again["version"]  # the same body twice is the same state
        manifest = c.get("/cx/v1/control/manifest").json()
        assert manifest["intelligence"] is True and "intelligence_tokens" in manifest["counters"]
        admin = c.get("/cx/v1/control/intelligence", headers={"Authorization": "Bearer nope"})
        assert admin.status_code == 401  # the operator's view only


def test_a_customer_is_never_told_the_provider_or_model(orgs_ctx):
    ctx = orgs_ctx
    calls: list = []
    ctx.intelligence.engine.provider = counting(calls)
    out = ctx.intelligence_score(GLOBEX, {"query": "onboarding", "candidates": [{"id": "a", "text": "onboarding"}]})
    text = json.dumps(out)
    assert "typesafe" not in text and "jev" not in text and "provider" not in out


def test_plan_features_hold_only_known_intelligence_switches():
    with pytest.raises(ContextgwError):
        plan_checked({"id": "pro", "features": {"intelligence_features": {"mind_reading": True}}})
    with pytest.raises(ContextgwError):
        plan_checked({"id": "pro", "features": {"intelligence_features": {"rerank": "yes"}}})
    assert plan_checked({"id": "pro", "features": {"intelligence_features": {"rerank": True}}})["features"]
