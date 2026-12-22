# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
from dataclasses import replace

import httpx
import pytest

from contextgw.core import config
from contextgw.core.model import ContextgwError
from tests.test_api.test_mcp import mcp, serving
from tests.test_intelligence.conftest import ADMIN, DEV, OUTSIDER, context, typesafe

DEPLOY = "what is the procedure for deploying and rolling back a service in production"
SPACES = lambda out: {r["space_id"] for r in out["results"]}  # noqa: E731


def auto(ctx, agent="dev-assistant", **setting):
    return ctx.intelligence_discovery_update(ADMIN, {"agent": agent, "mode": "auto", **setting})


def test_an_agent_searches_as_before_until_auto_discovery_is_turned_on(ictx):
    plain = ictx.search(DEV, {"query": DEPLOY})
    assert plain["results"] and "routing" not in plain
    assert ictx.intelligence_discovery(DEV, {"agent": "dev-assistant"})["mode"] == "off"


def test_a_search_without_spaces_is_routed_and_says_how(ictx):
    auto(ictx)
    got = ictx.search(DEV, {"query": DEPLOY})
    assert got["routing"]["selected"] == "engineering" and got["routing"]["outcome"] == "accepted"
    assert got["routing"]["decision_id"] and SPACES(got) == {"engineering"}
    assert {"relevance", "evidence"} <= set(got)  # the agent's features are on by default


def test_naming_spaces_always_wins(ictx):
    auto(ictx)
    got = ictx.search(DEV, {"query": DEPLOY, "spaces": ["company"]})
    assert "routing" not in got and SPACES(got) <= {"company"}
    with pytest.raises(ContextgwError) as e:
        ictx.search(DEV, {"query": DEPLOY, "spaces": ["finance"]})
    assert e.value.code == "forbidden"  # access is decided as before


def test_discovery_never_reaches_a_space_the_agent_may_not_read(ictx):
    auto(ictx, "random-bot")
    got = ictx.search(OUTSIDER, {"query": DEPLOY})
    assert SPACES(got) <= {"company"} and not {"engineering", "finance"} & SPACES(got)
    auto(ictx, "random-bot", spaces=["engineering"])  # a space it may not read cannot be chosen at all
    narrowed = ictx.search(OUTSIDER, {"query": DEPLOY})
    assert narrowed["results"] == [] and narrowed["routing"]["outcome"] == "no_match"


@pytest.mark.parametrize("fallback,found,listed", [("all", True, True), ("candidates", False, True),
                                                   ("none", False, False)])
def test_an_unsure_route_follows_the_agents_fallback(icfg, fallback, found, listed):
    unsure = {"context_routing:dev-assistant": {"threshold": 0.999}}
    ctx = context(replace(icfg, intelligence_policies=unsure))
    auto(ctx, fallback=fallback)
    got = ctx.search(DEV, {"query": DEPLOY})
    assert bool(got["results"]) is found and bool(got["routing"]["candidates"]) is listed
    assert got["routing"]["outcome"] == ("fallback_all" if fallback == "all" else "manual_selection")


def test_a_provider_that_fails_never_fails_the_search(icfg):
    ctx = context(icfg)
    ctx.intelligence.engine.provider = typesafe(lambda r: httpx.Response(503), retries=0)
    auto(ctx)
    got = ctx.search(DEV, {"query": DEPLOY})
    assert got["results"] and got["routing"]["outcome"] == "fallback_all"


def test_a_search_that_finds_nothing_gets_hints_and_is_counted_as_a_gap(ictx):
    auto(ictx)
    got = ictx.search(DEV, {"query": "zzqx wibble frobnicate"})
    assert got["results"] == [] and "no space matches" in got["reason"]
    assert got["hints"] == ["expand_query", "recommend"]
    assert ictx.intelligence_gaps(ADMIN, {})["gaps"]


def test_features_can_be_switched_off_for_one_agent(ictx):
    auto(ictx, features={"retrieval_scoring": False, "evidence_validation": False, "next_steps": False})
    got = ictx.search(DEV, {"query": DEPLOY})
    assert got["results"] and not {"relevance", "evidence", "hints"} & set(got)
    other = ictx.search(OUTSIDER, {"query": DEPLOY})
    assert "routing" not in other  # another agent is unaffected


def test_a_query_intent_plan_sets_how_many_results(ictx):
    ictx.intelligence_feature_update(ADMIN, {"features": {"query_intent": True}})
    auto(ictx, features={"query_intent": True})
    got = ictx.search(DEV, {"query": DEPLOY})
    assert got["intent"]["plan"]["top_k"] and len(got["results"]) <= got["intent"]["plan"]["top_k"]


def test_routing_is_recorded_for_the_audit_and_the_console(ictx):
    auto(ictx)
    ictx.search(DEV, {"query": DEPLOY})
    kinds = [d["decision_type"] for d in ictx.intelligence_decisions(ADMIN, {})["decisions"]]
    assert "context_routing" in kinds


def test_chat_augmentation_is_routed_too(ictx):
    auto(ictx)
    out = ictx.augment(DEV, {"messages": [{"role": "user", "content": DEPLOY}]})
    assert out["results"] and {r["space_id"] for r in out["results"]} == {"engineering"}


def test_settings_are_checked_and_only_admins_change_them(ictx):
    for bad in ({"mode": "sometimes"}, {"fallback": "x"}, {"spaces": ["nope"]}, {"features": {"nope": True}}):
        with pytest.raises(ContextgwError):
            ictx.intelligence_discovery_update(ADMIN, {"agent": "dev-assistant", **bad})
    with pytest.raises(ContextgwError) as e:
        ictx.intelligence_discovery_update(DEV, {"agent": "dev-assistant", "mode": "auto"})
    assert e.value.code == "forbidden"
    with pytest.raises(ContextgwError) as e:
        ictx.intelligence_discovery(DEV, {"agent": "random-bot"})
    assert e.value.code == "forbidden"
    saved = auto(ictx, spaces=["engineering"], fallback="candidates")
    assert saved["spaces"] == ["engineering"] and saved["fallback"] == "candidates" and saved["mode"] == "auto"


def test_a_setting_survives_a_restart(ictx, icfg):
    auto(ictx, fallback="none")
    again = context(icfg)
    assert again.intelligence_discovery(DEV, {"agent": "dev-assistant"})["fallback"] == "none"


def test_the_configured_defaults_apply_to_agents_without_a_setting(icfg):
    ctx = context(replace(icfg, intelligence_discovery_mode="auto"))
    assert ctx.search(DEV, {"query": DEPLOY})["routing"]["selected"] == "engineering"
    ctx.intelligence_discovery_update(ADMIN, {"agent": "dev-assistant", "mode": "off"})
    assert "routing" not in ctx.search(DEV, {"query": DEPLOY})


def test_rest_reads_and_writes_the_setting(iclient, auth):
    admin, dev = auth("ops-bot", role="admin"), auth("dev-assistant", groups=["engineering"])
    put = iclient.put("/cx/v1/agents/dev-assistant/discovery", json={"mode": "auto", "fallback": "candidates"},
                      headers=admin)
    assert put.status_code == 200 and put.json()["mode"] == "auto"
    assert iclient.get("/cx/v1/agents/dev-assistant/discovery", headers=dev).json()["fallback"] == "candidates"
    assert iclient.put("/cx/v1/agents/dev-assistant/discovery", json={"mode": "off"}, headers=dev).status_code == 403
    assert iclient.get("/cx/v1/agents/other/discovery", headers=dev).status_code == 403
    found = iclient.post("/cx/v1/search", json={"query": DEPLOY}, headers=dev).json()
    assert found["routing"]["selected"] == "engineering"


def test_the_configuration_refuses_an_unknown_mode(tmp_path):
    (tmp_path / "values.yaml").write_text("intelligence:\n  discovery_mode: sometimes\n")
    with pytest.raises(ValueError, match="discovery_mode"):
        config.load(tmp_path / "values.yaml")


async def test_an_mcp_client_just_asks(icfg, auth):
    auto(context(icfg))
    with serving(icfg) as url:
        async with mcp(url, auth("dev-assistant", groups=["engineering"])) as c:
            body = (await c.call_tool("ask", {"question": DEPLOY})).structured_content
    assert "service-deployment" in {s["document_id"] for s in body["sources"]}
