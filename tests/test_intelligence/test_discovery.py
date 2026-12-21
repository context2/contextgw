# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
from dataclasses import replace

import pytest

from contextgw.core.model import ContextgwError
from contextgw.intelligence.engine import Engine
from tests.test_intelligence.conftest import ADMIN, DEV, OUTSIDER, context

DEPLOY = "what is the procedure for deploying and rolling back a service in production"


def test_a_query_is_routed_to_the_space_that_holds_the_answer(ictx):
    got = ictx.intelligence_route(DEV, {"query": DEPLOY})
    assert got["selected"] == "engineering" and got["outcome"] == "accepted"
    assert got["decision"]["decision_type"] == "context_routing" and got["decision"]["provider"] == "rules"
    assert got["decision"]["policy"]["outcome"] == "accepted"


def test_the_provider_is_only_offered_spaces_the_caller_may_read(ictx):
    got = ictx.intelligence_route(OUTSIDER, {"query": DEPLOY})
    assert {c["id"] for c in got["candidates"]} == {"company"}  # engineering and finance are never even named
    assert got["selected"] != "engineering"


def test_a_query_that_fits_no_space_is_reported_not_forced(ictx):
    got = ictx.intelligence_route(DEV, {"query": "zzqx wibble frobnicate"})
    assert got["outcome"] == "no_match" and got["selected"] is None


def test_an_uncertain_choice_falls_back_to_manual_selection(icfg):
    strict = replace(icfg, intelligence_policies={"context_routing": {"threshold": 0.999}})
    ctx = context(strict)
    got = ctx.intelligence_route(DEV, {"query": DEPLOY})
    assert got["outcome"] == "manual_selection" and got["selected"] is None and got["fallback"] == "manual_selection"


def test_discover_searches_only_what_routing_selected_and_the_caller_may_read(ictx):
    got = ictx.intelligence_discover(DEV, {"query": DEPLOY})
    assert got["routing"]["selected"] == "engineering"
    assert got["results"] and {r["space_id"] for r in got["results"]} == {"engineering"}
    assert {"relevance", "evidence"} <= set(got)


def test_discover_never_reaches_a_space_the_caller_cannot_read(ictx):
    got = ictx.intelligence_discover(OUTSIDER, {"query": DEPLOY})
    assert all(r["space_id"] == "company" for r in got["results"])


def test_discover_without_a_match_returns_nothing_and_says_why(ictx):
    got = ictx.intelligence_discover(DEV, {"query": "zzqx wibble frobnicate"})
    assert got["results"] == [] and "no registered space" in got["reason"]


def test_a_space_may_declare_topics_that_steer_routing(icfg):
    icfg.spaces["finance"].topics = ["invoice", "payroll"]
    icfg.spaces["finance"].read = ["*"]
    ctx = context(icfg)
    assert ctx.intelligence_route(OUTSIDER, {"query": "payroll invoice schedule"})["selected"] == "finance"


def test_agents_are_recommended_only_to_callers_allowed_to_see_them(icfg):
    agents = [{"name": "dev-helper", "capabilities": ["kubernetes", "deployment"]},
              {"name": "finance-bot", "capabilities": ["budgeting"], "visible_to": ["group:finance"]},
              {"name": "kb-bot", "capabilities": ["documentation"], "available": False}]
    ctx = context(replace(icfg, intelligence_agents=agents))
    got = ctx.intelligence_route(DEV, {"query": "fix the failing kubernetes deployment", "kind": "agent"})
    assert got["selected"] == "dev-helper"
    assert {c["id"] for c in got["candidates"]} == {"dev-helper", "dev-assistant"}  # not finance-bot, kb-bot is down


def test_tools_and_sources_can_be_ranked(ictx):
    tools = {"search": "find passages about internal systems", "query_table": "exact numbers and totals"}
    got = ictx.intelligence_route(DEV, {"query": "find passages about deployment", "kind": "tool", "tools": tools})
    assert got["selected"] == "search"
    assert ictx.intelligence_route(DEV, {"query": DEPLOY, "kind": "source"})["selected_sources"][0] == "engineering"
    with pytest.raises(ContextgwError, match="tools"):
        ictx.intelligence_route(DEV, {"query": DEPLOY, "kind": "tool"})


def test_source_reliability_reorders_sources(icfg):
    icfg.spaces["company"].read = ["*"]
    ctx = context(replace(icfg, intelligence_source_reliability={"company": 5.0}))
    ranked = ctx.intelligence_route(DEV, {"query": "onboarding policy vendor deployment", "kind": "source"})
    assert ranked["candidates"][0]["id"] == "company"


def test_everything_is_off_unless_enabled(cfg):
    ctx = context(cfg)
    with pytest.raises(ContextgwError, match="intelligence.enabled"):
        ctx.intelligence_route(DEV, {"query": DEPLOY})
    assert ctx.describe()["intelligence"] == {"enabled": False, "features": []}
    assert ctx.search(DEV, {"query": "rollback"})["results"]  # retrieval is unchanged


def test_a_feature_can_be_switched_off(icfg):
    ctx = context(replace(icfg, intelligence_features={"context-discovery": False}))
    with pytest.raises(ContextgwError, match="context_discovery"):
        ctx.intelligence_route(DEV, {"query": DEPLOY})
    assert Engine(replace(icfg, intelligence_features={"agent_routing": False})).features["agent_routing"] is False


def test_the_scope_of_a_token_decides_who_may_ask(iclient, auth):
    body = {"query": DEPLOY}
    ok = iclient.post("/cx/v1/intelligence/route", json=body, headers=auth("dev-assistant", groups=["engineering"]))
    assert ok.status_code == 200 and ok.json()["selected"] == "engineering"
    write_only = iclient.post("/cx/v1/intelligence/route", json=body, headers=auth("bot", scopes=["cx:write"]))
    assert write_only.status_code == 403
    assert ADMIN.role == "admin"


def test_agents_in_a_space_access_list_are_recommended_without_being_listed(icfg):
    ctx = context(icfg)
    got = ctx.intelligence_route(DEV, {"query": "debug the deployment of a service", "kind": "agent"})
    assert got["selected"] == "dev-assistant"
    assert ctx.intelligence_route(OUTSIDER, {"query": "debug the deployment", "kind": "agent"})["candidates"] == []
    hidden = replace(icfg, intelligence_agents=[{"name": "dev-assistant", "available": False}])
    got = context(hidden).intelligence_route(DEV, {"query": "debug the deployment", "kind": "agent"})
    assert got["candidates"] == []
