# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Tenants: a person's sign-in makes a hidden root, never an organization; they create up to three organizations."""
import re
import time
from dataclasses import replace

import pytest

from contextgw.core.config import ORG_ID, TENANCY_STARTER
from contextgw.core.model import ContextgwError, Org, Principal
from contextgw.extensions import console_members as members
from contextgw.extensions import console_orgs as orgs
from contextgw.extensions import sso
from contextgw.tenancy.control import plan_checked

from .conftest import ACME_ADMIN, GLOBEX_ADMIN, context, first_org, signed_in

UID = "u_" + "3f9a1c2b7d4e" + "0" * 12
BOB = "u_" + "b0b0b0b0b0b0" + "0" * 12
ADA = {"name": "Ada Lovelace", "email": "ada@example.com"}
PLAN = plan_checked({"id": "basic", "limits": {"orgs": 3, "spaces": 3}})


def test_the_same_person_twice_gets_one_hidden_root(tctx):
    first = tctx.tenancy.create_tenant(UID, ADA, PLAN)
    again = tctx.tenancy.create_tenant(UID, {**ADA, "name": "Someone Else"}, PLAN)
    assert first.org_id == again.org_id == "u-3f9a1c2b7d4e" and re.match(ORG_ID, first.org_id)
    assert again.hidden is True and again.name == "" and again.owner == UID and again.origin == "signup"
    assert again.created_at and again.parent is None
    assert [o for o in tctx.cfg.orgs if o.startswith("u-")] == ["u-3f9a1c2b7d4e"]
    assert tctx.tenancy.hidden(first.org_id) and tctx.tenancy.tenant_size(first.org_id) == 0


def test_the_root_keeps_a_technical_plan_and_the_starter_plan_has_no_organization_limit(tctx):
    top = tctx.tenancy.create_tenant(UID, ADA, PLAN)
    assert tctx.tenancy.plan_of(top.org_id) == PLAN
    assert plan_checked(TENANCY_STARTER)["name"] == "Basic" and "orgs" not in TENANCY_STARTER["limits"]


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


def test_the_size_of_a_tenant_counts_its_visible_tree(tctx):
    assert tctx.tenancy.tenant_size("acme") == 2 and tctx.tenancy.tenant_size("globex") == 1
    tctx.tenancy.put(Org("acme-eu-north", parent="acme-eu"))
    assert tctx.tenancy.tenant_size("acme") == 3
    assert tctx.tenancy.tenant_of("acme-eu-north") == "acme" and tctx.tenancy.tenant_of("nowhere") is None
    root, made, _ = first_org(tctx, UID, "ada@example.com", "Ada Labs")
    assert made == "ada-labs" and tctx.cfg.orgs[made].parent == root and tctx.tenancy.tenant_size(root) == 1


def test_another_replica_sees_a_tenant_made_on_this_one(tcfg):
    one, two = context(replace(tcfg)), context(replace(tcfg))
    top = one.tenancy.create_tenant(UID, ADA, PLAN)
    two.tenancy._loaded = time.monotonic() - 3  # the refresh after an unknown organization is not held back
    owner = Principal("ada@example.com", role="admin", org=top.org_id)
    assert two.tenancy.reach(owner, True) == frozenset({top.org_id})


def test_a_person_creates_three_organizations_and_the_fourth_is_refused(tctx):
    root, made, owner = first_org(tctx, UID, "ada@example.com", "Ada Labs")
    for n in (1, 2):
        assert orgs.console_save_org(tctx, owner, {"org_id": f"ada-{n}", "name": f"Team {n}"})["created"]
        assert tctx.cfg.orgs[f"ada-{n}"].parent == root  # beside the first, inside the tenant
    with pytest.raises(ContextgwError) as e:
        orgs.console_save_org(tctx, owner, {"org_id": "ada-3", "name": "Team 3"})
    assert e.value.code == "quota_exceeded" and e.value.status == 429
    assert e.value.message == "You can create up to 3 organizations."
    listed = orgs.console_orgs(tctx, owner, {})
    assert listed["limit"] == {"orgs": 3, "used": 3}
    assert sorted(o["org_id"] for o in listed["tree"]) == ["ada-1", "ada-2", made]
    assert all(o["depth"] == 0 for o in listed["tree"]) and root not in {o["org_id"] for o in listed["orgs"]}
    for oid in ("ada-1", "ada-2", made):
        assert tctx.cfg.orgs[oid].plan["id"] == "free" and tctx.cfg.orgs[oid].plan["name"] == "Basic"


def test_the_cap_is_the_tenants_setting_and_a_plan_never_overrides_it(tcfg):
    ctx = context(replace(tcfg, sso={"tenants": {"enabled": True, "max_orgs": 2}}))
    root, _, owner = first_org(ctx, UID, "ada@example.com", "Ada Labs")
    ctx.tenancy.put(replace(ctx.cfg.orgs[root], plan=plan_checked({"id": "pro", "limits": {"orgs": 10}})))
    assert orgs.console_save_org(ctx, owner, {"org_id": "ada-two", "name": "Two"})["created"]
    with pytest.raises(ContextgwError) as e:
        orgs.console_save_org(ctx, owner, {"org_id": "ada-three", "name": "Three"})
    assert e.value.code == "quota_exceeded" and e.value.message == "You can create up to 2 organizations."


def test_a_plain_install_has_no_organization_limit(tctx):
    tctx.tenancy.put(Org("acme", "Acme", plan={"id": "basic", "limits": {"orgs": 1}}))
    assert orgs.console_save_org(tctx, ACME_ADMIN, {"org_id": "acme-us", "name": "US"})["created"]
    assert orgs.console_orgs(tctx, GLOBEX_ADMIN, {})["limit"]["orgs"] is None


def test_the_hidden_root_is_never_listed_chosen_or_counted(tctx):
    root, made, owner = first_org(tctx, UID, "ada@example.com", "Ada Labs")
    listed = orgs.console_orgs(tctx, owner, {})
    assert {o["org_id"] for o in listed["tree"]} == {made} and listed["current"] == made
    assert [m["org_id"] for m in members.memberships(tctx, UID)] == [made]
    for call in (orgs.console_org, orgs.console_delete_org, members.console_org_members):
        with pytest.raises(ContextgwError) as e:
            call(tctx, owner, {"org_id": root})
        assert e.value.code == "not_found", call
    with pytest.raises(ContextgwError) as e:
        orgs.console_invite(tctx, owner, {"email": "linus@example.com", "org_id": root})
    assert e.value.code == "not_found"
    detail = orgs.console_org(tctx, owner, {"org_id": made})
    assert detail["tenant"] is None and detail["main"] is False and detail["plan"]["name"] == "Basic"
    view = sso.tenant_view(tctx, UID, {"org": made})
    assert view == {"owner": True, "onboarded": False, "limit_orgs": 3, "orgs": 1, "needs_org": False}
    orgs.console_invite(tctx, owner, {"email": "linus@example.com", "org_id": made})
    [waiting] = members.invitations_for(tctx, "linus@example.com")
    assert waiting["tenant_name"] is None and waiting["name"] == "Ada Labs"


def test_a_session_bound_to_the_hidden_root_does_nothing(tctx):
    root = tctx.tenancy.create_tenant(UID, ADA, PLAN).org_id
    bound = signed_in(tctx, UID, "ada@example.com", root, role="member")
    with pytest.raises(ContextgwError) as e:
        tctx.search(bound, {"query": "onboarding"})
    assert e.value.code == "forbidden"
    assert sso.tenant_view(tctx, UID, {"org": root})["needs_org"] is True


def test_deleting_the_last_organization_returns_the_person_to_onboarding(tctx):
    root, made, owner = first_org(tctx, UID, "ada@example.com", "Ada Labs")
    assert orgs.console_delete_org(tctx, owner, {"org_id": made})["deleted"]  # the one signed in to, their own
    assert made not in tctx.cfg.orgs and tctx.tenancy.tenant_size(root) == 0
    assert sso.tenant_view(tctx, UID, {"org": root})["needs_org"] is True


def test_a_root_made_before_is_always_hidden_and_its_content_moves_to_the_first_organization(tctx):
    from pathlib import Path

    from contextgw.guardrails import identity
    from contextgw.providers.users import table
    empty, full = "u_" + "70b6ca88dc99" + "0" * 12, "u_" + "a481472d788d" + "0" * 12
    for uid, name in ((empty, "itsthw9's organization"), (full, "admin's workspace")):
        tctx.tenancy.put(Org("u-" + uid[2:14], name, owner=uid, origin="signup", plan={"id": "pro"}, hidden=False))
    tctx.tenancy.put(Org("uygy", "uygy", parent="u-70b6ca88dc99", plan={"id": "free", "name": "Basic"}))
    table(tctx.cfg, "users").put(full, {"email": "admin@example.com", "name": "Admin"})
    tctx.cfg.spaces = {**tctx.cfg.spaces, "kept": replace(tctx.cfg.spaces["acme-wiki"], space_id="kept",
                                                           org="u-a481472d788d")}
    reg, folder = identity.registry(tctx.cfg), Path(tctx.cfg.jwks).parent
    agents = {s: identity.issue(folder, s, org="u-70b6ca88dc99", reg=reg, aud=tctx.cfg.audience, iss=tctx.cfg.issuer)
              for s in ("efwe", "jono", "wefwe")}
    assert sso.settle(tctx, "u-70b6ca88dc99") == "uygy"
    for token, jti in agents.values():
        p = identity.authenticate(f"Bearer {token}", tctx.cfg)  # the same token, now inside uygy
        assert p.org == "uygy" and p.token == jti
    made = sso.settle(tctx, "u-a481472d788d")
    assert made == "admin-s-organization" and tctx.cfg.orgs[made].name == "admin's organization"
    assert tctx.cfg.orgs[made].parent == "u-a481472d788d" and tctx.cfg.orgs[made].plan["name"] == "Basic"
    assert tctx.cfg.spaces["kept"].org == made  # the same space id, in the new organization
    for root in ("u-70b6ca88dc99", "u-a481472d788d"):
        assert tctx.cfg.orgs[root].hidden is True and tctx.tenancy.hidden(root)
    assert [m["org_id"] for m in members.memberships(tctx, empty)] == ["uygy"]
    assert [m["org_id"] for m in members.memberships(tctx, full)] == [made]
    assert tctx.tenancy.tenant_size("u-70b6ca88dc99") == 1 and tctx.tenancy.tenant_size("u-a481472d788d") == 1
    assert sso.settle(tctx, "u-70b6ca88dc99") is None and sso.settle(tctx, "u-a481472d788d") is None  # once
    assert [o for o in tctx.cfg.orgs.values() if o.parent == "u-a481472d788d"] == [tctx.cfg.orgs[made]]


def test_one_tenant_never_reaches_another_tenants_organizations(tctx):
    _, ada_org, ada = first_org(tctx, UID, "ada@example.com", "Ada Labs")
    bob_root, bob_org, bob = first_org(tctx, BOB, "bob@example.com", "Bob Labs")
    assert {o["org_id"] for o in orgs.console_orgs(tctx, bob, {})["tree"]} == {bob_org}
    for call, body in ((orgs.console_org, {"org_id": ada_org}), (orgs.console_delete_org, {"org_id": ada_org}),
                       (orgs.console_save_org, {"org_id": ada_org, "name": "Taken"}),
                       (members.console_org_members, {"org_id": ada_org}),
                       (orgs.console_invite, {"email": "x@example.com", "org_id": ada_org})):
        with pytest.raises(ContextgwError) as e:
            call(tctx, bob, body)
        assert e.value.code == "not_found", call
    with pytest.raises(ContextgwError) as e:
        orgs.console_save_org(tctx, ada, {"org_id": "sneaky", "name": "Sneaky", "parent": bob_root})
    assert e.value.code == "forbidden"
    assert orgs.console_orgs(tctx, ada, {})["limit"] == {"orgs": 3, "used": 1}


def test_a_token_of_any_kind_bound_to_a_hidden_root_acts_and_is_listed_in_the_first_organization(tctx):
    from pathlib import Path

    from contextgw.extensions.control_people import registered
    from contextgw.guardrails import identity
    root = "u-70b6ca88dc99"
    tctx.tenancy.put(Org(root, owner="u_" + "70b6ca88dc99" + "0" * 12, origin="signup", hidden=True))
    tctx.tenancy.put(Org("uygy", "uygy", parent=root, plan={"id": "free", "name": "Basic"}))
    reg, folder = identity.registry(tctx.cfg), Path(tctx.cfg.jwks).parent
    for subject, signed in (("jono", True), ("efwe", False)):
        token, _ = identity.issue(folder, subject, org=root, reg=reg, signed=signed, aud=tctx.cfg.audience,
                                  iss=tctx.cfg.issuer)
        p = identity.authenticate(f"Bearer {token}", tctx.cfg)
        assert p.org == root  # the token itself is unchanged
        assert tctx.tenancy.visible(p).org == "uygy"
        assert "results" in tctx.search(p, {"query": "onboarding"})  # never refused as the hidden root
    rows = registered(tctx, None)
    assert {(r["subject"], r["org"]) for r in rows if r["subject"] in ("jono", "efwe")} == {("jono", "uygy"),
                                                                                           ("efwe", "uygy")}
    assert root not in {r["org"] for r in rows}
    assert {r["subject"] for r in registered(tctx, "uygy")} >= {"jono", "efwe"}
    alone = "u-a481472d788d"
    tctx.tenancy.put(Org(alone, owner="u_" + "a481472d788d" + "0" * 12, origin="signup", hidden=True))
    token, _ = identity.issue(folder, "lonely", org=alone, reg=reg, aud=tctx.cfg.audience, iss=tctx.cfg.issuer)
    with pytest.raises(ContextgwError) as e:  # no organization yet: refused with the onboarding message
        tctx.search(identity.authenticate(f"Bearer {token}", tctx.cfg), {"query": "x"})
    assert e.value.code == "forbidden" and "first organization" in e.value.message
