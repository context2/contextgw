# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import json
from dataclasses import replace

import httpx
import pytest

from contextgw.core.model import ContextgwError
from tests.test_intelligence.conftest import ADMIN, DEV, OUTSIDER, context, reply, typesafe

PICK = {"type": "choice", "choice": "engineering", "confidence": 0.9,
        "probabilities": {"engineering": 0.95, "company": 0.05, "none": 0.0}}
DEPLOY = "what is the procedure for deploying a new production service"


def with_provider(ctx, provider):
    ctx.intelligence.engine.provider = provider
    return ctx


def test_a_typesafe_answer_drives_the_decision_and_its_cost_is_attributed(icfg):
    seen = []

    def handler(request):
        seen.append(json.loads(request.content))
        return reply({"pick": PICK}, tokens=1_000_000)

    ctx = with_provider(context(icfg), typesafe(handler))
    got = ctx.intelligence_route(DEV, {"query": DEPLOY})
    assert got["selected"] == "engineering" and got["decision"]["provider"] == "typesafe"
    assert got["decision"]["metadata"]["model"] == "jev-1.16.0"
    assert set(seen[0]["questions"]["pick"]["criteria"]) == {"engineering", "company", "none"}  # finance is hidden
    usage = ctx.intelligence_usage(ADMIN)
    assert usage["by_agent"]["dev-assistant"]["tokens"] == 1_000_000
    assert usage["by_agent"]["dev-assistant"]["cost_usd"] == pytest.approx(icfg.intelligence_price_per_million)


def test_a_provider_that_fails_falls_back_to_the_rules_and_is_counted(icfg):
    ctx = with_provider(context(icfg), typesafe(lambda r: httpx.Response(503), retries=0))
    got = ctx.intelligence_route(DEV, {"query": DEPLOY})
    assert got["decision"]["metadata"]["fallback"] is True and got["decision"]["provider"] == "rules"
    assert got["outcome"] == "manual_selection"  # a failed provider never auto-accepts
    usage = ctx.intelligence_usage(ADMIN)
    assert usage["fallback_rate"] == 1.0 and usage["error_rate"] == 1.0
    assert ctx.search(DEV, {"query": "rollback"})["results"]  # retrieval does not depend on the provider


def test_the_same_question_is_answered_from_the_cache(icfg):
    calls = []

    def handler(request):
        calls.append(1)
        return reply({"pick": PICK})

    ctx = with_provider(context(replace(icfg, intelligence_cache_ttl=60)), typesafe(handler))
    ctx.intelligence_route(DEV, {"query": DEPLOY})
    ctx.intelligence_route(DEV, {"query": DEPLOY})
    assert len(calls) == 1
    assert [d["cache_hit"] for d in ctx.intelligence_decisions(ADMIN, {})["decisions"]] == [True, False]


def test_decisions_are_recorded_without_the_content_asked_about(ictx):
    ictx.intelligence_route(DEV, {"query": "secret-codename-phoenix deployment"})
    log = json.dumps(ictx.intelligence_decisions(ADMIN, {})["decisions"])
    assert "secret-codename-phoenix" not in log and "engineering" in log


def test_policies_are_versioned_compared_and_only_admins_change_them(ictx):
    assert ictx.intelligence_policies(ADMIN)["policy_version"] == "v1"
    for call in (lambda: ictx.intelligence_policy_update(DEV, {"policies": {"context_routing": {"threshold": 0.5}}}),
                 lambda: ictx.intelligence_compare(DEV, {"a": "v1", "b": "v2"})):
        with pytest.raises(ContextgwError) as e:
            call()
        assert e.value.code == "forbidden"
    ictx.intelligence_route(DEV, {"query": DEPLOY})
    ictx.intelligence_route(DEV, {"query": "deploy rollback production"})
    changed = ictx.intelligence_policy_update(ADMIN, {"policies": {"context-routing": {"threshold": 0.3}}})
    assert changed["version"] == "v2" and changed["policies"]["context_routing"]["threshold"] == 0.3
    assert changed["policies"]["lifecycle"]["threshold"] == 0.8  # what was not changed carries over
    assert ictx.intelligence_route(DEV, {"query": DEPLOY})["decision"]["policy"]["version"] == "v2"
    compared = ictx.intelligence_compare(ADMIN, {"a": "v1", "b": "v2", "decision_type": "context_routing"})
    assert compared["decisions"] >= 2
    assert compared["versions"]["v2"]["accepted"] >= compared["versions"]["v1"]["accepted"]
    assert [v["version"] for v in ictx.intelligence_policies(ADMIN)["versions"]] == ["v1", "v2"]
    assert "versions" not in ictx.intelligence_policies(DEV)
    with pytest.raises(ContextgwError, match="v9"):
        ictx.intelligence_compare(ADMIN, {"a": "v1", "b": "v9"})
    with pytest.raises(ContextgwError, match="threshold"):
        ictx.intelligence_policy_update(ADMIN, {"policies": {"context_routing": {"threshold": 7}}})


def test_history_and_usage_are_scoped_to_the_caller_unless_admin(ictx):
    ictx.intelligence_route(DEV, {"query": DEPLOY})
    ictx.intelligence_route(OUTSIDER, {"query": "onboarding policy"})
    mine = ictx.intelligence_decisions(DEV, {})["decisions"]
    assert {d["agent"] for d in mine} == {"dev-assistant"}
    with pytest.raises(ContextgwError) as e:
        ictx.intelligence_decisions(DEV, {"agent": "random-bot"})
    assert e.value.code == "forbidden"
    assert {d["agent"] for d in ictx.intelligence_decisions(ADMIN, {})["decisions"]} == {"dev-assistant", "random-bot"}
    assert set(ictx.intelligence_usage(DEV)["by_agent"]) == {"dev-assistant"}
    usage = ictx.intelligence_usage(ADMIN)
    assert usage["decisions"] == 2 and set(usage["latency_ms"]) == {"p50", "p95", "p99"}
    assert sum(usage["confidence"].values()) == 2 and "context_routing" in usage["by_type"]


def test_history_and_policy_versions_survive_a_restart(ictx, icfg):
    ictx.intelligence_policy_update(ADMIN, {"policies": {"context_routing": {"threshold": 0.4}}})
    ictx.intelligence_route(DEV, {"query": DEPLOY})
    again = context(icfg)
    assert again.intelligence_policies(ADMIN)["policy_version"] == "v2"
    assert len(again.intelligence_decisions(ADMIN, {})["decisions"]) == 1


def test_the_rest_binding_serves_every_intelligence_route(iclient, auth):
    dev = auth("dev-assistant", groups=["engineering"])
    admin = auth("ops-bot", role="admin")
    assert iclient.post("/cx/v1/intelligence/discover", json={"query": DEPLOY}, headers=dev).json()["results"]
    assert iclient.get("/cx/v1/intelligence/decisions", headers=dev).json()["decisions"]
    assert iclient.get("/cx/v1/intelligence/usage", headers=admin).json()["decisions"] >= 1
    assert iclient.get("/cx/v1/intelligence/policies", headers=admin).json()["versions"]
    assert iclient.get("/cx/v1/intelligence/review", headers=admin).json()["reviews"] == []
    put = iclient.put("/cx/v1/intelligence/policies", json={"policies": {"lifecycle": {"threshold": 0.9}}},
                      headers=admin)
    assert put.status_code == 200 and put.json()["version"] == "v2"
    assert iclient.put("/cx/v1/intelligence/policies", json={"policies": {"lifecycle": {}}},
                       headers=dev).status_code == 403
    assert iclient.post("/cx/v1/intelligence/policies/compare", json={"a": "v1", "b": "v2"},
                        headers=admin).status_code == 200
    spec = iclient.get("/cx/v1/openapi.json").json()["paths"]
    assert "/cx/v1/intelligence/classify" in spec and "/cx/v1/intelligence/evaluate" in spec



def test_an_admin_switches_a_feature_and_it_survives_a_restart(icfg):
    ctx = context(icfg)
    assert ctx.intelligence_policies(ADMIN, {})["features"]["rerank"] is False
    got = ctx.intelligence_feature_update(ADMIN, {"features": {"rerank": True, "agent_routing": False}})
    assert got["features"]["rerank"] is True and got["features"]["agent_routing"] is False
    with pytest.raises(ContextgwError, match="unknown"):
        ctx.intelligence_feature_update(ADMIN, {"features": {"telepathy": True}})
    with pytest.raises(ContextgwError):
        ctx.intelligence_feature_update(DEV, {"features": {"rerank": True}})
    again = context(icfg)
    assert again.intelligence_policies(ADMIN, {})["features"]["rerank"] is True
