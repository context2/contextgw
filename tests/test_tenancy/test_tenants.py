# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Tenants: a person's sign-in makes their own top-level organization, the same one every time after."""
import re
import time
from dataclasses import replace

import pytest

from contextgw.core.config import ORG_ID, TENANCY_STARTER
from contextgw.core.model import ContextgwError, Org, Principal
from contextgw.extensions import console_orgs as orgs
from contextgw.tenancy.control import plan_checked

from .conftest import ACME_ADMIN, GLOBEX_ADMIN, context

UID = "u_" + "3f9a1c2b7d4e" + "0" * 12
ADA = {"name": "Ada Lovelace", "email": "ada@example.com"}
PLAN = plan_checked({"id": "basic", "limits": {"orgs": 3, "spaces": 3}})


def test_the_same_person_twice_gets_one_organization(tctx):
    first = tctx.tenancy.create_tenant(UID, ADA, PLAN)
    again = tctx.tenancy.create_tenant(UID, {**ADA, "name": "Someone Else"}, PLAN)
    assert first.org_id == again.org_id == "u-3f9a1c2b7d4e" and re.match(ORG_ID, first.org_id)
    assert again.name == "Ada's organization" and again.owner == UID and again.origin == "signup"
    assert again.created_at and again.parent is None
    assert [o for o in tctx.cfg.orgs if o.startswith("u-")] == ["u-3f9a1c2b7d4e"]


def test_a_tenant_starts_on_the_starter_plan(tctx):
    top = tctx.tenancy.create_tenant(UID, ADA, PLAN)
    assert tctx.tenancy.plan_of(top.org_id) == PLAN == {"id": "basic", "name": "Standard",
                                                        "limits": {"orgs": 3, "spaces": 3}}
    assert plan_checked(TENANCY_STARTER)["name"] == "Basic" and TENANCY_STARTER["limits"]["orgs"] == 3


def test_the_starter_plan_keeps_its_id_free_and_reads_basic():
    assert TENANCY_STARTER["id"] == "free" and plan_checked(TENANCY_STARTER)["name"] == "Basic"
    assert plan_checked({"id": "basic"})["name"] == "Standard" and plan_checked({"id": "pro"})["name"] == "Ultimate"
    assert plan_checked({"id": "pro", "name": "Pro"}) == {"id": "pro", "name": "Ultimate"}  # the id stays pro


def test_an_organization_saved_with_a_plans_old_name_reads_its_new_one(tcfg):
    one = context(replace(tcfg))
    saved = {"old": {**Org("old", "Old").as_dict(), "plan": {"id": "pro", "name": "Pro", "limits": {"spaces": 5}}},
             "gold": {**Org("gold", "Gold").as_dict(), "plan": {"id": "gold", "name": "Pro"}}}
    one.tenancy.keys.put("ORGS", saved)
    two = context(replace(tcfg))
    assert two.tenancy.plan_of("old") == {"id": "pro", "name": "Ultimate", "limits": {"spaces": 5}}
    assert two.tenancy.plan_of("gold")["name"] == "Pro"  # a plan of the control plane's own keeps its name


def test_an_organization_of_another_owner_is_never_taken(tctx):
    tctx.tenancy.put(Org("u-3f9a1c2b7d4e", "Taken", owner="u_someone-else"))
    with pytest.raises(ContextgwError) as e:
        tctx.tenancy.create_tenant(UID, ADA, PLAN)
    assert e.value.code == "invalid_request"


def test_the_size_of_a_tenant_counts_its_whole_tree(tctx):
    assert tctx.tenancy.tenant_size("acme") == 2 and tctx.tenancy.tenant_size("globex") == 1
    tctx.tenancy.put(Org("acme-eu-north", parent="acme-eu"))
    assert tctx.tenancy.tenant_size("acme") == 3
    assert tctx.tenancy.tenant_of("acme-eu-north") == "acme" and tctx.tenancy.tenant_of("nowhere") is None


def test_a_name_without_a_person_name_comes_from_the_email(tctx):
    top = tctx.tenancy.create_tenant(UID, {"email": "grace@example.com"}, PLAN)
    assert top.name == "grace's organization"


def test_another_replica_sees_a_tenant_made_on_this_one(tcfg):
    one, two = context(replace(tcfg)), context(replace(tcfg))
    top = one.tenancy.create_tenant(UID, ADA, PLAN)
    two.tenancy._loaded = time.monotonic() - 3  # the refresh after an unknown organization is not held back
    owner = Principal("ada@example.com", role="admin", org=top.org_id)
    assert two.tenancy.reach(owner, True) == frozenset({top.org_id})


def test_the_organization_limit_holds_for_a_tenant_even_without_a_control_plane(tctx):
    top = tctx.tenancy.create_tenant(UID, ADA, PLAN)
    owner = Principal("ada@example.com", role="admin", org=top.org_id)
    for n in (1, 2):
        assert orgs.console_save_org(tctx, owner, {"org_id": f"ada-{n}", "name": f"Team {n}"})["created"]
    with pytest.raises(ContextgwError) as e:
        orgs.console_save_org(tctx, owner, {"org_id": "ada-3", "name": "Team 3"})
    assert e.value.code == "quota_exceeded" and e.value.status == 429
    assert "the Standard plan allows 3 organizations, the main one included" in e.value.message
    listed = orgs.console_orgs(tctx, owner, {})
    assert listed["limit"] == {"orgs": 3, "used": 3, "plan": "Standard"}
    assert [(o["org_id"], o["depth"]) for o in listed["tree"]] == [(top.org_id, 0), ("ada-1", 1), ("ada-2", 1)]
    made = tctx.cfg.orgs["ada-1"]
    assert made.origin == "console" and made.created_at and made.plan["id"] == "free"  # its own plan, not Standard


def test_a_plain_install_has_no_organization_limit(tctx):
    tctx.tenancy.put(Org("acme", "Acme", plan={"id": "basic", "limits": {"orgs": 1}}))
    assert orgs.console_save_org(tctx, ACME_ADMIN, {"org_id": "acme-us", "name": "US"})["created"]
    assert orgs.console_orgs(tctx, GLOBEX_ADMIN, {})["limit"]["orgs"] is None
