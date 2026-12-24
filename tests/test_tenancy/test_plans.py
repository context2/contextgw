# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import pytest

from contextgw.core.model import ContextgwError, Org
from contextgw.extensions import console as tokens
from contextgw.extensions import console_orgs as orgs
from contextgw.extensions import console_spaces as spaces
from contextgw.guardrails import identity

from .conftest import ACME, ACME_ADMIN, EU, GLOBEX, GLOBEX_ADMIN, PLAIN_ADMIN, person


def plan(ctx, org: str = "acme", **parts) -> None:
    """Give an organization a plan the control plane would have pushed."""
    ctx.tenancy.put(Org(org, org.title(), managed=True, plan={"id": "test", "name": "Test", **parts}))


def refused(call, code: str, *args):
    with pytest.raises(ContextgwError) as e:
        call(*args)
    assert e.value.code == code
    return e.value


def test_a_plan_is_not_enforced_until_a_control_plane_is_connected(tctx):
    plan(tctx, limits={"searches_per_day": 1})
    for _ in range(3):
        assert tctx.search(ACME, {"query": "onboarding"})["results"]


def test_searches_per_day_stops_the_organization_and_no_other(connected):
    plan(connected, limits={"searches_per_day": 2})
    for _ in range(2):
        connected.search(ACME, {"query": "onboarding"})
    error = refused(connected.search, "quota_exceeded", ACME, {"query": "onboarding"})
    assert error.status == 429 and "searches in a day" in error.message and "Retry-After" in error.headers
    assert connected.search(GLOBEX, {"query": "onboarding"})["results"]


def test_context_tokens_and_intelligence_calls_per_day_are_capped(connected):
    plan(connected, limits={"context_tokens_per_day": 1})
    connected.search(ACME, {"query": "onboarding"})
    refused(connected.search, "quota_exceeded", ACME, {"query": "onboarding"})
    plan(connected, "globex", limits={"intelligence_calls_per_day": 0})
    error = refused(connected.intelligence_policies, "quota_exceeded", GLOBEX_ADMIN, {})
    assert "intelligence" in error.message


def test_requests_per_minute_is_capped_per_organization(connected):
    plan(connected, limits={"requests_per_minute": 2})
    connected.capabilities(ACME, {})
    connected.capabilities(ACME, {})
    refused(connected.capabilities, "quota_exceeded", ACME, {})
    assert connected.capabilities(GLOBEX, {})["provider"]


def test_a_feature_the_plan_lacks_is_refused_with_the_plan_named(connected):
    plan(connected, features={"memory": False})
    error = refused(connected.recall, "plan_required", ACME, {})
    assert error.status == 402 and "Test plan" in error.message and "memory" in error.message
    assert connected.search(ACME, {"query": "onboarding"})["results"]


def test_a_child_organization_uses_its_parents_plan(connected):
    plan(connected, limits={"searches_per_day": 1})
    assert connected.tenancy.plan_of("acme-eu")["id"] == "test"
    connected.search(EU, {"query": "onboarding"})
    refused(connected.search, "quota_exceeded", EU, {"query": "onboarding"})


def test_no_limit_in_a_plan_means_unlimited(connected):
    plan(connected, limits={"spaces": 3})
    for _ in range(5):
        assert connected.search(ACME, {"query": "onboarding"})["results"]


def test_a_new_space_counts_against_the_plan_and_belongs_to_its_creator(connected):
    plan(connected, limits={"spaces": 2})
    base = {"name": "New", "read": ["agent:acme-admin"], "sources": []}  # a customer names its own, never everyone
    assert spaces.console_create_space(connected, ACME_ADMIN, {**base, "space_id": "acme-two"})["created"]
    assert connected.cfg.spaces["acme-two"].org == "acme"
    assert "acme-two" not in connected.spaces_of(GLOBEX_ADMIN)
    error = refused(spaces.console_create_space, "quota_exceeded", connected, ACME_ADMIN,
                    {**base, "space_id": "acme-3"})
    assert error.message == "Your plan allows up to 2 spaces."
    assert spaces.console_create_space(connected, GLOBEX_ADMIN, {**base, "space_id": "globex-two",
                                                                 "read": ["agent:globex-admin"]})["created"]


def test_a_space_is_never_moved_to_another_organization_by_an_update(connected):
    base = {"name": "Renamed", "read": ["*"], "sources": []}
    spaces.console_update_space(connected, ACME_ADMIN, {**base, "space_id": "acme-wiki"})
    assert connected.cfg.spaces["acme-wiki"].org == "acme"
    refused(spaces.console_update_space, "forbidden", connected, GLOBEX_ADMIN, {**base, "space_id": "acme-wiki"})
    refused(spaces.console_delete_space, "not_found", connected, GLOBEX_ADMIN, {"space_id": "acme-wiki"})
    refused(spaces.console_sync_space, "not_found", connected, GLOBEX_ADMIN, {"space_id": "acme-wiki"})


def test_a_new_document_counts_against_the_plan_but_a_changed_one_does_not(connected):
    plan(connected, limits={"documents": 1})
    existing = connected.store.hashes("acme-wiki")
    assert existing
    again = next(iter(existing))
    done = connected.ingest(ACME_ADMIN, {"space_id": "acme-wiki", "document_id": again, "title": "T", "content": "x"})
    assert done["chunks"] >= 1
    refused(connected.ingest, "quota_exceeded", ACME_ADMIN,
            {"space_id": "acme-wiki", "document_id": "brand-new", "title": "T", "content": "x"})


def test_a_connector_the_plan_does_not_list_is_refused(connected):
    plan(connected, features={"connectors": ["files"]})
    connected.tenancy.connector(ACME, "files")
    error = refused(connected.tenancy.connector, "plan_required", ACME, "s3")
    assert "s3 connector" in error.message
    connected.tenancy.connector(GLOBEX, "s3")


def test_tokens_belong_to_the_callers_organization_and_count_against_the_plan(connected):
    plan(connected, limits={"tokens": 1})
    made = tokens.console_create_token(connected, ACME_ADMIN, {"subject": "bot-a"})
    assert identity.authenticate(f"Bearer {made['token']}", connected.cfg).org == "acme"
    error = refused(tokens.console_create_token, "quota_exceeded", connected, ACME_ADMIN, {"subject": "bot-b"})
    assert "tokens" in error.message
    assert tokens.console_create_token(connected, GLOBEX_ADMIN, {"subject": "bot-g"})["token"]


def test_an_admin_cannot_issue_a_token_for_an_organization_it_does_not_manage(connected):
    refused(tokens.console_create_token, "forbidden", connected, ACME_ADMIN, {"subject": "x", "org": "globex"})
    refused(tokens.console_create_token, "forbidden", connected, ACME_ADMIN, {"subject": "x", "org": "root"})
    inside = tokens.console_create_token(connected, ACME_ADMIN, {"subject": "x", "org": "acme-eu"})
    assert identity.authenticate(f"Bearer {inside['token']}", connected.cfg).org == "acme-eu"
    refused(tokens.console_create_token, "forbidden", connected, PLAIN_ADMIN, {"subject": "x", "org": "globex"})


def test_a_plain_installs_admin_may_issue_a_token_for_any_organization(tctx):
    made = tokens.console_create_token(tctx, PLAIN_ADMIN, {"subject": "x", "org": "globex"})
    assert identity.authenticate(f"Bearer {made['token']}", tctx.cfg).org == "globex"
    none = tokens.console_create_token(tctx, PLAIN_ADMIN, {"subject": "y"})
    assert identity.authenticate(f"Bearer {none['token']}", tctx.cfg).org is None


def test_tokens_are_listed_revoked_and_renewed_only_inside_the_callers_organization(connected):
    mine = tokens.console_create_token(connected, ACME_ADMIN, {"subject": "bot-a"})
    theirs = tokens.console_create_token(connected, GLOBEX_ADMIN, {"subject": "bot-g"})
    assert {t["subject"] for t in tokens.console_tokens(connected, ACME_ADMIN, {})["tokens"]} == {"bot-a"}
    refused(tokens.console_revoke_token, "not_found", connected, ACME_ADMIN, {"id": theirs["id"]})
    refused(tokens.console_renew_token, "not_found", connected, ACME_ADMIN, {"id": theirs["id"]})
    renewed = tokens.console_renew_token(connected, ACME_ADMIN, {"id": mine["id"]})
    assert identity.authenticate(f"Bearer {renewed['token']}", connected.cfg).org == "acme"


def test_usage_counts_what_was_done_and_not_what_was_asked(connected):
    connected.search(ACME, {"query": "onboarding"})
    refused(connected.search, "forbidden", ACME, {"query": "x", "spaces": ["globex-wiki"]})
    connected.tenancy.meter.flush()
    row = next(r for r in connected.tenancy.meter.rows(org="acme"))
    assert row["counts"]["searches"] == 2 and row["counts"]["errors"] == 1
    assert "query" not in str(row) and "onboarding" not in str(row)


def test_capabilities_show_a_caller_its_own_plan_and_what_today_used(connected):
    plan(connected, limits={"searches_per_day": 10})
    connected.search(ACME, {"query": "onboarding"})
    mine = connected.capabilities(ACME, {})["organization"]
    assert mine["org_id"] == "acme" and mine["plan"]["limits"] == {"searches_per_day": 10}
    assert mine["used_today"]["searches"] == 1


def test_the_console_lists_creates_and_deletes_organizations_inside_the_callers(tctx):
    listed = orgs.console_orgs(tctx, ACME_ADMIN, {})
    assert {o["org_id"] for o in listed["orgs"]} == {"acme"} and listed["platform"] is False  # not the inner ones
    assert listed["current"] == "acme" and listed["default"] == "root"
    assert listed["orgs"][0]["plan"]["name"] == "Standard"  # never "none"
    assert {o["org_id"] for o in orgs.console_orgs(tctx, PLAIN_ADMIN, {})["orgs"]} == {"root", "acme", "globex"}
    made = orgs.console_save_org(tctx, ACME_ADMIN, {"org_id": "acme-us", "name": "Acme US"})
    assert made["created"] and tctx.cfg.orgs["acme-us"].parent == "acme"
    refused(orgs.console_save_org, "forbidden", tctx, ACME_ADMIN, {"org_id": "x", "name": "X", "parent": "globex"})
    refused(orgs.console_save_org, "not_found", tctx, GLOBEX_ADMIN, {"org_id": "acme-us", "name": "Hijacked"})
    refused(orgs.console_delete_org, "not_found", tctx, GLOBEX_ADMIN, {"org_id": "acme-us"})
    assert orgs.console_delete_org(tctx, ACME_ADMIN, {"org_id": "acme-us"})["deleted"]
    assert "acme-us" not in tctx.cfg.orgs


def test_an_administrator_cannot_suspend_or_delete_the_organization_it_is_in(tctx):
    refused(orgs.console_save_org, "invalid_request", tctx, ACME_ADMIN,
            {"org_id": "acme", "name": "Acme", "status": "suspended"})
    refused(orgs.console_delete_org, "invalid_request", tctx, ACME_ADMIN, {"org_id": "acme"})


def test_only_an_admin_manages_organizations(tctx):
    developer = person("dev", "acme", "developer")
    refused(orgs.console_orgs, "forbidden", tctx, developer, {})
    refused(orgs.console_save_org, "forbidden", tctx, developer, {"org_id": "x", "name": "X"})


def test_with_a_control_plane_connected_the_console_cannot_change_organizations(connected):
    refused(orgs.console_save_org, "invalid_request", connected, PLAIN_ADMIN, {"org_id": "new", "name": "New"})
    listed = orgs.console_orgs(connected, PLAIN_ADMIN, {})
    assert listed["managed"] is True and listed["control_plane"] == "test plane"


def test_a_declared_or_control_managed_organization_cannot_be_edited_in_the_console(tctx):
    refused(orgs.console_save_org, "invalid_request", tctx, PLAIN_ADMIN, {"org_id": "globex", "name": "Renamed"})
    tctx.tenancy.put(Org("managed-one", "Managed", managed=True))
    listed = {o["org_id"]: o for o in orgs.console_orgs(tctx, PLAIN_ADMIN, {})["orgs"]}
    assert listed["globex"]["declared"] is True and listed["managed-one"]["managed"] is True


def test_the_agent_listing_never_names_another_organizations_agents(connected):
    from contextgw.extensions import console_runtime as runtime
    connected.search(ACME, {"query": "onboarding"})
    connected.search(GLOBEX, {"query": "onboarding"})
    names = {a["agent"] for a in runtime.console_agents(connected, ACME_ADMIN, {})["agents"]}
    assert "acme-bot" in names and "globex-bot" not in names


def test_the_default_organization_is_chosen_by_a_platform_admin_and_kept(tctx):
    from dataclasses import replace

    from contextgw.tenancy.service import Tenancy
    first = dict(tctx.cfg.orgs)
    assert orgs.console_default_org(tctx, PLAIN_ADMIN, {"org_id": "acme"})["default"] is True
    assert tctx.cfg.default_org == "acme" and orgs.console_orgs(tctx, PLAIN_ADMIN, {})["default"] == "acme"
    assert Tenancy(replace(tctx.cfg, orgs=first, default_org="root")).cfg.default_org == "acme"
    refused(orgs.console_default_org, "invalid_request", tctx, PLAIN_ADMIN, {"org_id": "acme-eu"})
    refused(orgs.console_default_org, "invalid_request", tctx, PLAIN_ADMIN, {"org_id": "nowhere"})
    refused(orgs.console_default_org, "forbidden", tctx, ACME_ADMIN, {"org_id": "acme"})


def test_a_plan_may_cap_the_organizations_of_a_tenant():
    from contextgw.tenancy.control import plan_checked

    assert plan_checked({"id": "basic", "limits": {"orgs": 3}})["limits"] == {"orgs": 3}
    assert plan_checked({"id": "free"})["name"] == "Basic"
    with pytest.raises(ContextgwError) as e:
        plan_checked({"id": "basic", "limits": {"orgs": -1}})
    assert e.value.code == "invalid_request"
