# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Playground insights: where a search was routed and why, each decision in plain words, on every plan."""
import json
from dataclasses import replace
from pathlib import Path

import httpx
import pytest

from contextgw.core.config import INTELLIGENCE_FEATURES
from contextgw.core.model import Principal
from contextgw.extensions import console_insights, console_playground
from contextgw.tenancy.control import plan_checked

from ..test_tenancy.conftest import ACME_ADMIN, GLOBEX_ADMIN, PLAIN_ADMIN, customers
from .conftest import OUTSIDER, context, reply, typesafe

FEATURE = "playground_insights"
WORDS = {"High", "Medium", "Low"}
HIDDEN = ("typesafe", "jev", "rules", "heuristic", "yaml", "helm")


def sure(request: httpx.Request) -> httpx.Response:
    """Every question answered with confidence: the first option for a choice, yes for the rest."""
    out = {}
    for name, q in json.loads(request.content)["questions"].items():
        if q["type"] == "choice":
            pick = next(k for k in q["criteria"] if k != "none")
            out[name] = {"type": "choice", "choice": pick, "probabilities": {pick: 0.95}}
        else:
            out[name] = {"type": "noul", "noul": 0.95}
    return reply(out, tokens=5)


def down(request: httpx.Request) -> httpx.Response:
    return httpx.Response(500)


def search(ctx, who, query="How do I roll back a deployment?"):
    return console_playground.console_playground_search(ctx, who, console_playground.PlaygroundSearch(query=query))


@pytest.fixture
def served(icfg):
    ctx = context(icfg)
    ctx.intelligence.engine.provider = typesafe(sure)
    return ctx


@pytest.fixture
def hosted(cfg):
    ctx = context(replace(customers(cfg), intelligence_enabled=True, intelligence_cache_ttl=0))
    ctx.tenancy.connect("plane", None)
    ctx.intelligence.engine.provider = typesafe(sure)
    return ctx


def test_a_search_returns_insights_with_routing_decisions_and_a_held_back_count(served):
    found = search(served, PLAIN_ADMIN)["insights"]
    assert found["available"] and found["title"] == "Insights"
    assert found["routing"] and all({"name", "reason", "fit", "searched"} <= set(r) for r in found["routing"])
    assert {d["policy"] for d in found["decisions"]} >= {"Where to search", "Passage relevance", "Enough evidence"}
    assert all(d["confidence"] in WORDS and d["summary"] for d in found["decisions"])
    assert isinstance(found["held_back"], int)


def test_a_provider_that_fails_still_gives_insights_marked_basic(icfg):
    ctx = context(icfg)
    ctx.intelligence.engine.provider = typesafe(down, retries=0)
    found = search(ctx, PLAIN_ADMIN)["insights"]
    assert found["available"] and found["title"] == "Basic insights"
    assert found["routing"] and all(d["confidence"] in WORDS for d in found["decisions"])


def test_insights_are_answered_by_rules_when_intelligence_is_off(cfg):
    ctx = context(cfg)
    assert ctx.intelligence.engine.enabled is False
    found = search(ctx, PLAIN_ADMIN)["insights"]
    assert found["available"] and found["title"] == "Basic insights" and found["decisions"]
    assert ctx.intelligence.engine.store.decisions(limit=1) == []  # nothing is recorded when intelligence is off


def test_an_operator_switch_turns_the_panel_off_with_a_plain_note(served):
    served.intelligence.engine.features[FEATURE] = False
    found = search(served, PLAIN_ADMIN)["insights"]
    assert found["available"] is False and found["message"]


def test_the_feature_is_on_for_basic_standard_and_ultimate(hosted):
    for plan_id, intelligence in (("free", False), ("basic", False), ("pro", True)):
        plan = plan_checked({"id": plan_id, "features": {"intelligence": intelligence}})
        hosted.tenancy.put(replace(hosted.cfg.orgs["acme"], plan=plan))
        assert hosted.intelligence.refused_by(ACME_ADMIN, FEATURE) is None
    off = plan_checked({"id": "pro", "features": {"intelligence_features": {FEATURE: False}}})
    hosted.tenancy.put(replace(hosted.cfg.orgs["acme"], plan=off))
    assert hosted.intelligence.refused_by(ACME_ADMIN, FEATURE)


def test_a_plan_without_intelligence_still_refuses_the_other_features_but_not_insights(hosted):
    hosted.tenancy.put(replace(hosted.cfg.orgs["acme"],
                               plan=plan_checked({"id": "free", "features": {"intelligence": False}})))
    assert hosted.intelligence.refused_by(ACME_ADMIN, "context_discovery")
    assert hosted.intelligence.refused_by(ACME_ADMIN, FEATURE) is None
    assert FEATURE in INTELLIGENCE_FEATURES


def test_there_is_no_daily_cap_on_insights_even_on_a_plan_with_no_intelligence_calls(hosted):
    plan = plan_checked({"id": "free", "limits": {"intelligence_calls_per_day": 0},
                         "features": {"intelligence": False}})
    hosted.tenancy.put(replace(hosted.cfg.orgs["globex"], plan=plan))
    for _ in range(4):
        assert search(hosted, GLOBEX_ADMIN)["insights"]["available"]


def test_insights_meter_the_provider_tokens_of_the_organization(hosted):
    search(hosted, GLOBEX_ADMIN)
    assert hosted.tenancy.meter.used("globex", "intelligence_tokens") > 0
    assert hosted.tenancy.meter.used("acme", "intelligence_tokens") == 0


def test_a_customer_never_sees_the_provider_the_model_or_how_it_is_set_up(hosted):
    text = json.dumps(search(hosted, GLOBEX_ADMIN)["insights"]).lower()
    assert not [w for w in HIDDEN if w in text]


def test_passages_hidden_by_access_rules_are_counted_not_shown(served):
    found = console_insights.insights(served, OUTSIDER, "deploy canary rollback", [], None)
    assert found["held_back"] > 0 and "engineering" not in json.dumps(found["routing"])
    assert console_insights.insights(served, Principal("ops-bot", None, role="admin"), "deploy", [], None)[
        "held_back"] == 0


def test_a_confidence_is_a_word_never_a_figure():
    assert [console_insights.word(s) for s in (None, 0.2, 0.6, 0.84, 0.85, 1.0)] == [
        "Low", "Low", "Medium", "Medium", "High", "High"]


def test_the_console_panel_and_its_demo_data_name_no_provider_or_setup_step():
    root = Path(__file__).resolve().parents[2] / "console" / "src"
    panel = (root / "pages" / "playground" / "Insights.tsx").read_text().lower().replace("access rules", "")
    demo = (root / "demo.ts").read_text()
    demo = demo[demo.index("const playgroundInsights"):demo.index("const POLICY_BASE")]
    demo = demo.lower().replace("access rules", "")
    assert not [w for w in (*HIDDEN, "module", "env:") if w in panel or w in demo]
