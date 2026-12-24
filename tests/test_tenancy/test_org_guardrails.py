# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Guardrails an organization sets for itself: limits under its plan, its own content chain, and nobody else's."""
import json
from pathlib import Path

import pytest

from contextgw.core.model import ContextgwError, Org, Principal
from contextgw.extensions import console_guardrails as og
from contextgw.guardrails import identity
from contextgw.providers.users import table

from .conftest import ACME, ACME_ADMIN, GLOBEX, PLAIN_ADMIN, agent_headers

PLAN = {"requests_per_minute": 30, "searches_per_day": 500, "context_tokens_per_day": 50000}
MEMBER = Principal("acme-member", role="member", org="acme")


def plan(ctx, org: str = "acme", **limits) -> None:
    ctx.tenancy.put(Org(org, org.title(), managed=True, plan={"id": "test", "name": "Test", "limits": limits}))


@pytest.fixture
def hosted(connected):
    """The three customers once a control plane is connected, acme on a plan, with the organizations' guardrails."""
    og.forget()
    plan(connected, **PLAN)
    og.install(connected)
    folder, reg = connected.cfg.jwks.rsplit("/", 1)[0], identity.registry(connected.cfg)
    identity.issue(folder, "cal", org="acme", reg=reg)
    identity.issue(folder, "dot", org="globex", reg=reg)
    yield connected
    og.forget()


def refused(call, *args) -> ContextgwError:
    with pytest.raises(ContextgwError) as e:
        call(*args)
    return e.value


def chain(*items) -> dict:
    return {"chain": [{"id": "secrets-redaction"}, *items]}


def text_of(ctx, who) -> str:
    """The onboarding document as the caller's organization receives it."""
    found = ctx.search(who, {"query": "laptop"})["results"][0]
    return ctx.fetch_document(who, {"document_id": found["document_id"]})["content"]


def names(guardrails) -> list:
    return [getattr(g, "name", None) for g in guardrails]


def test_the_view_shows_each_limit_beside_its_plan_ceiling_and_the_baseline_locked(hosted):
    view = og.console_org_guardrails(hosted, ACME_ADMIN, {})
    assert view["enabled"] and view["can_edit"] and view["org_id"] == "acme" and view["plan"] == "Test"
    assert view["ceilings"] == {"requests_per_minute": 30, "agent_requests_per_minute": 30,
                                "agent_tokens_per_day": 50000, "tokens_per_response": 50000, "searches_per_day": 500}
    assert set(view["limits"].values()) == {None} and view["agent_choices"] == ["cal"]
    locked = [c["id"] for c in view["catalog"] if c["locked"]]
    assert locked == ["secrets-redaction"] and view["chain"][0]["id"] == "secrets-redaction"
    assert {c["id"] for c in view["chain"]} == set(og.CATALOG)
    names = " ".join(c["title"] + c["description"] for c in view["catalog"]).lower()
    assert not any(word in names for word in ("presidio", "onnx", "model", "module", "values.yaml", "url"))


def test_a_limit_above_the_plan_is_refused_in_plain_words(hosted):
    error = refused(og.console_set_org_guardrails_limits, hosted, ACME_ADMIN, {"requests_per_minute": 31})
    assert error.code == "invalid_request" and error.message.startswith("Your plan allows up to 30 ")
    error = refused(og.console_set_org_guardrails_limits, hosted, ACME_ADMIN,
                    {"agents": {"cal": {"tokens_per_day": 50001}}})
    assert "Your plan allows up to 50,000" in error.message
    error = refused(og.console_set_org_guardrails_limits, hosted, ACME_ADMIN, {"agents": {"dot": {}}})
    assert "Not an agent of this organization: dot" in error.message
    saved = og.console_set_org_guardrails_limits(hosted, ACME_ADMIN, {"requests_per_minute": 30,
                                                                      "agents": {"cal": {"requests_per_minute": 5}}})
    assert saved["limits"]["requests_per_minute"] == 30 and saved["agents"] == {"cal": {"requests_per_minute": 5}}


def test_the_organizations_own_limits_stop_its_requests_and_no_other(hosted):
    og.console_set_org_guardrails_limits(hosted, ACME_ADMIN, {"agent_requests_per_minute": 2, "searches_per_day": 3})
    hosted.capabilities(ACME, {})
    hosted.capabilities(ACME, {})
    error = refused(hosted.capabilities, ACME, {})
    assert error.code == "rate_limited" and "Retry-After" in error.headers
    for _ in range(3):
        assert hosted.capabilities(GLOBEX, {})  # another organization's settings never apply


def test_an_agent_override_and_the_answer_size_cap_apply(hosted):
    cal = Principal("cal", org="acme")
    og.console_set_org_guardrails_limits(hosted, ACME_ADMIN, {"tokens_per_response": 5, "agent_requests_per_minute": 1,
                                                              "agents": {"cal": {"requests_per_minute": 3}}})
    for _ in range(3):
        hosted.capabilities(cal, {})
    refused(hosted.capabilities, cal, {})
    out = hosted.search(Principal("other", org="acme"), {"query": "onboarding"})
    assert out["usage"]["tokens_returned"] <= 5


def test_order_and_on_or_off_are_applied_to_a_real_answer(hosted):
    assert "laptop" in text_of(hosted, ACME)
    og.console_set_org_guardrails_chain(hosted, ACME_ADMIN, chain({"id": "denylist", "params": {"terms": ["laptop"]}}))
    assert "laptop" not in text_of(hosted, ACME) and "[REDACTED]" in text_of(hosted, ACME)
    og.console_set_org_guardrails_chain(hosted, ACME_ADMIN, chain(
        {"id": "denylist", "on": False, "params": {"terms": ["laptop"]}}))
    assert "laptop" in text_of(hosted, ACME)
    cut = {"id": "length-limit", "params": {"max_characters": 100}}
    deny = {"id": "denylist", "params": {"terms": ["cut"]}}
    og.console_set_org_guardrails_chain(hosted, ACME_ADMIN, chain(cut, deny))
    assert "[cut]" not in text_of(hosted, ACME) and "[[REDACTED]]" in text_of(hosted, ACME)
    og.console_set_org_guardrails_chain(hosted, ACME_ADMIN, chain(deny, cut))
    assert "[cut]" in text_of(hosted, ACME)
    assert "laptop" in text_of(hosted, GLOBEX) and "[cut]" not in text_of(hosted, GLOBEX)  # never another's


def test_the_baseline_cannot_be_removed_or_turned_off(hosted):
    error = refused(og.console_set_org_guardrails_chain, hosted, ACME_ADMIN, {"chain": [{"id": "network-pii"}]})
    assert "Secret masking is always on" in error.message
    error = refused(og.console_set_org_guardrails_chain, hosted, ACME_ADMIN,
                    {"chain": [{"id": "secrets-redaction", "on": False}]})
    assert "always on" in error.message
    og.console_set_org_guardrails_chain(hosted, ACME_ADMIN, chain({"id": "network-pii"}))
    found = hosted.fetch_document(ACME, {"document_id": hosted.search(ACME, {"query": "legacy billing"})[
        "results"][0]["document_id"]})
    assert "sk_live_" not in found["content"] and "secret_redacted" in found["flags"]


def test_a_check_not_offered_or_a_bad_setting_is_refused(hosted):
    for item, words in [({"id": "remote"}, "not available"), ({"id": "presidio-pii"}, "not available"),
                        ({"id": "length-limit", "params": {"max_characters": 5}}, "whole number"),
                        ({"id": "exfiltration-links", "params": {"allow_hosts": ["not a host"]}}, "site name"),
                        ({"id": "pii-redaction", "params": {"kinds": ["dna"]}}, "not one of"),
                        ({"id": "denylist", "params": {"regex": ".*"}}, "no setting")]:
        assert words in refused(og.console_set_org_guardrails_chain, hosted, ACME_ADMIN, chain(item)).message


def test_a_broken_saved_setting_fails_closed_to_the_platform_chain(hosted):
    before = names(hosted.chain("acme-wiki"))
    table(hosted.cfg, og.TABLE).put("acme", {"org": "acme", "chain": [{"id": "remote", "on": True}]})
    og.forget()
    assert names(hosted.chain("acme-wiki")) == before
    table(hosted.cfg, og.TABLE).put("acme", {"org": "acme", "chain": [{"id": "network-pii"}]})
    og.forget()
    assert "secrets-redaction" in [g.name for g in hosted.chain("acme-wiki")]  # put back even when left out


def test_a_member_reads_the_settings_and_cannot_change_them(hosted):
    view = og.console_org_guardrails(hosted, MEMBER, {})
    assert view["enabled"] and view["can_edit"] is False
    for call, body in [(og.console_set_org_guardrails_limits, {}), (og.console_set_org_guardrails_chain, chain()),
                       (og.console_reset_org_guardrails, {})]:
        assert refused(call, hosted, MEMBER, body).code == "forbidden"


def test_reset_goes_back_to_the_platform(hosted):
    before = names(hosted.chain("acme-wiki"))
    og.console_set_org_guardrails_limits(hosted, ACME_ADMIN, {"searches_per_day": 3})
    og.console_set_org_guardrails_chain(hosted, ACME_ADMIN, chain({"id": "network-pii"}))
    assert og.console_reset_org_guardrails(hosted, ACME_ADMIN, {"part": "chain"})["custom"] == {
        "limits": True, "chain": False}
    view = og.console_reset_org_guardrails(hosted, ACME_ADMIN, {})
    assert view["custom"] == {"limits": False, "chain": False} and table(hosted.cfg, og.TABLE).get("acme") is None
    assert names(hosted.chain("acme-wiki")) == before


def test_settings_are_kept_per_organization(hosted):
    og.console_set_org_guardrails_limits(hosted, ACME_ADMIN, {"searches_per_day": 3})
    globex_admin = Principal("globex-admin", role="admin", org="globex")
    assert og.console_org_guardrails(hosted, globex_admin, {})["limits"]["searches_per_day"] is None
    assert og.limits_for(hosted, "globex", "dot") == {} and og.limits_for(hosted, "acme", "x") == {
        "searches_per_day": 3}


def test_a_plain_install_keeps_its_own_guardrails(tctx):
    og.forget()
    og.install(tctx)
    before = names(tctx.chain("acme-wiki"))
    assert og.console_org_guardrails(tctx, ACME_ADMIN, {}) == {"enabled": False}
    assert refused(og.console_set_org_guardrails_limits, tctx, ACME_ADMIN, {}).code == "forbidden"
    table(tctx.cfg, og.TABLE).put("acme", {"org": "acme", "chain": [{"id": "secrets-redaction"}],
                                          "limits": {"requests_per_minute": 1}})
    og.forget()
    assert names(tctx.chain("acme-wiki")) == before
    for _ in range(3):
        tctx.capabilities(ACME, {})
    assert og.console_org_guardrails(tctx, PLAIN_ADMIN, {}) == {"enabled": False}
    og.forget()


def test_the_api_reads_saves_and_resets_for_an_organizations_admin(plane, tcfg):
    plane.post("/cx/v1/control/connect", json={"name": "plane"})
    limits = {"requests_per_minute": 30, "searches_per_day": 500}
    plane.put("/cx/v1/control/orgs/initech", json={"name": "Initech", "plan": {"id": "basic", "limits": limits}})
    admin = agent_headers(tcfg, "ini-admin", "initech", role="admin")
    member = agent_headers(tcfg, "ini-bot", "initech", role="member")
    base = "/cx/v1/admin/console/guardrails/org"
    view = plane.get(base, headers=admin)
    assert view.status_code == 200 and view.json()["ceilings"]["requests_per_minute"] == 30
    over = plane.put(f"{base}/limits", json={"requests_per_minute": 99}, headers=admin)
    assert over.status_code == 400 and over.json()["detail"].startswith("Your plan allows up to 30")
    done = plane.put(f"{base}/limits", json={"requests_per_minute": 10}, headers=admin)
    assert done.status_code == 200 and done.json()["limits"]["requests_per_minute"] == 10
    body = chain({"id": "prompt-injection-scan"}, {"id": "length-limit", "params": {"max_characters": 2000}})
    saved = plane.put(f"{base}/chain", json=body, headers=admin).json()
    on = [c["id"] for c in saved["chain"] if c["on"]]
    assert on == ["secrets-redaction", "prompt-injection-scan", "length-limit"]
    assert plane.put(f"{base}/chain", json=body, headers=member).status_code == 403
    assert plane.get(base, headers=member).json()["can_edit"] is False
    assert plane.post(f"{base}/reset", headers=admin).json()["custom"] == {"limits": False, "chain": False}
    ops = [json.loads(line)["op"] for line in Path(tcfg.audit).read_text().splitlines() if line.strip()]
    assert {"console_set_org_guardrails_limits", "console_set_org_guardrails_chain",
            "console_reset_org_guardrails"} <= set(ops)
    og.forget()
