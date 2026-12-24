# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Members: a person keeps their own tenant and joins other organizations by accepting invites to them."""
import time
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from contextgw.core.model import ContextgwError, Org, Principal
from contextgw.extensions import console_members as members
from contextgw.extensions import console_orgs as orgs
from contextgw.gateway.main import build_app
from contextgw.guardrails import identity
from contextgw.providers.users import table
from contextgw.tenancy.control import plan_checked

from .conftest import context, control_token, signed_in

ADA, LINUS, BOB = "u_" + "a" * 24, "u_" + "1" * 24, "u_" + "b" * 24
PRO = plan_checked({"id": "pro", "limits": {"orgs": 5, "spaces": 50}})
BASE = "/cx/v1/control"


def someone(ctx, uid: str, email: str, verified: bool = True, first: str | None = None) -> dict:
    """A person after signing in: their hidden root and, when named, the first organization onboarding made."""
    record = {"iss": "https://idp", "sub": uid[2:8], "email": email, "subject": email if verified else uid[2:8],
              "name": email.split("@")[0].title(), "role": "admin", "status": "active", "created_at": 1}
    table(ctx.cfg, "users").put(uid, record)
    top = ctx.tenancy.create_tenant(uid, record, PRO)
    org = orgs.create_first(ctx, Principal(email), top.org_id, first) if first else top.org_id
    table(ctx.cfg, "users").update(uid, org=org, home=top.org_id, tenant_owner=True)
    return table(ctx.cfg, "users").get(uid)


@pytest.fixture
def people(connected):
    """Ada (with her own organization and research beside it), Linus with none yet, and Bob with his own."""
    ada = someone(connected, ADA, "ada@example.com", first="Ada")
    someone(connected, LINUS, "linus@example.com")
    someone(connected, BOB, "bob@example.com", first="Bob")
    owner = signed_in(connected, ADA, "ada@example.com", ada["org"])
    assert orgs.console_save_org(connected, owner, {"org_id": "research", "name": "Research"})["created"]
    assert connected.cfg.orgs["research"].parent == connected.tenancy.home_of(ADA)
    return connected, ada["org"], owner


def test_a_new_child_starts_on_free_and_never_takes_its_parents_plan(people):
    ctx, top, _ = people
    child = ctx.cfg.orgs["research"]
    assert ctx.tenancy.plan_of(ctx.tenancy.home_of(ADA))["id"] == "pro"  # the hidden root's, never shown
    assert ctx.tenancy.plan_of(top)["id"] == "free"
    assert child.plan["id"] == "free" and ctx.tenancy.plan_of("research")["id"] == "free"
    assert ctx.tenancy.plan_of("research")["limits"]["spaces"] == 1  # the starter plan's, not Ultimate's 50


def test_linus_accepts_and_works_in_research_while_keeping_his_own_tenant(people):
    ctx, top, owner = people
    orgs.console_invite(ctx, owner, {"email": "linus@example.com", "org_id": "research", "role": "developer"})
    linus = table(ctx.cfg, "users").get(LINUS)
    [waiting] = members.invitations_for(ctx, "linus@example.com")
    assert waiting["org_id"] == "research" and waiting["tenant_name"] is None
    row = members.accept(ctx, LINUS, linus, "research")
    assert members.accept(ctx, LINUS, linus, "research") == row  # twice is once
    held = members.memberships(ctx, LINUS)
    assert [(m["org_id"], m["relation"], m["role"]) for m in held] == [("research", "member", "developer")]
    assert ctx.cfg.orgs[ctx.tenancy.home_of(LINUS)].owner == LINUS  # his own tenant is intact, and hidden
    assert [m["org_id"] for m in members.memberships(ctx, ADA)] == [top, "research"]


def test_a_tenant_shows_no_plan_and_only_organizations_are_offered_to_switch_to(people):
    from contextgw.extensions.sso import tenant_view

    ctx, top, _ = people
    view = tenant_view(ctx, ADA, table(ctx.cfg, "users").get(ADA))
    assert view["limit_orgs"] == 3 and view["orgs"] == 2  # the tenant's cap, never the root plan's 5
    assert not {"plan", "plan_id", "plan_name", "org_id", "name"} & set(view)
    held = members.memberships(ctx, ADA)
    assert [m["org_id"] for m in held] == [top, "research"]
    assert all(m["plan"] for m in held)  # each organization names its own plan, the tenant has none
    assert held[0]["name"] == "Ada" and ctx.tenancy.home_of(ADA) not in {m["org_id"] for m in held}


def test_several_organizations_may_invite_the_same_person(people):
    ctx, top, owner = people
    for org in ("research", top):
        orgs.console_invite(ctx, owner, {"email": "linus@example.com", "org_id": org})
    assert {i["org_id"] for i in members.invitations_for(ctx, "linus@example.com")} == {"research", top}
    with pytest.raises(ContextgwError) as e:
        orgs.console_invite(ctx, owner, {"email": "linus@example.com", "org_id": "research"})
    assert e.value.code == "conflict"
    orgs.console_revoke_invite(ctx, owner, {"email": "linus@example.com", "org_id": "research"})
    assert [i["org_id"] for i in members.invitations_for(ctx, "linus@example.com")] == [top]


def test_an_invite_is_seen_only_by_the_email_it_names(people):
    ctx, _, owner = people
    orgs.console_invite(ctx, owner, {"email": "linus@example.com", "org_id": "research"})
    assert members.invitations_for(ctx, "bob@example.com") == []
    bob = table(ctx.cfg, "users").get(BOB)
    with pytest.raises(ContextgwError) as e:
        members.accept(ctx, BOB, bob, "research")
    assert e.value.code == "not_found"
    bob_admin = Principal("bob@example.com", role="admin", org=bob["org"])
    assert orgs.console_invites(ctx, bob_admin, {})["invites"] == []  # another tenant's admin sees none of it


def test_an_unverified_email_cannot_accept(people):
    ctx, _, owner = people
    orgs.console_invite(ctx, owner, {"email": "linus@example.com", "org_id": "research"})
    unverified = {**table(ctx.cfg, "users").get(LINUS), "subject": "not-the-email"}
    with pytest.raises(ContextgwError) as e:
        members.accept(ctx, LINUS, unverified, "research")
    assert e.value.code == "forbidden"


def test_an_admin_of_research_cannot_list_the_top_organizations_members(people):
    ctx, top, owner = people
    orgs.console_invite(ctx, owner, {"email": "linus@example.com", "org_id": "research", "role": "admin"})
    members.accept(ctx, LINUS, table(ctx.cfg, "users").get(LINUS), "research")
    research_admin = Principal("linus@example.com", role="admin", org="research")
    listed = members.console_org_members(ctx, research_admin, {"org_id": "research"})["members"]
    assert [m["relation"] for m in listed] == ["owner", "member"]
    for org in (top, ctx.tenancy.home_of(BOB)):
        with pytest.raises(ContextgwError) as e:
            members.console_org_members(ctx, research_admin, {"org_id": org})
        assert e.value.code == "not_found"
    with pytest.raises(ContextgwError) as e:
        members.console_set_member(ctx, research_admin, {"org_id": "research", "uid": ADA, "role": "member"})
    assert e.value.code == "invalid_request"  # the owner's own row


def test_removing_a_member_ends_their_sessions_in_that_organization(people):
    ctx, _, owner = people
    orgs.console_invite(ctx, owner, {"email": "linus@example.com", "org_id": "research"})
    members.accept(ctx, LINUS, table(ctx.cfg, "users").get(LINUS), "research")
    reg = identity.registry(ctx.cfg)
    _, inside = identity.issue(reg.folder if hasattr(reg, "folder") else ctx.cfg.jwks.rsplit("/", 1)[0],
                               "linus@example.com", org="research", reg=reg,
                               extra={"kind": "session", "user": LINUS})
    table(ctx.cfg, "users").update(LINUS, org="research")
    assert members.console_remove_member(ctx, owner, {"org_id": "research", "uid": LINUS})["removed"]
    assert reg.get(inside)["revoked_at"]
    assert table(ctx.cfg, "users").get(LINUS)["org"] == ctx.tenancy.home_of(LINUS)
    assert members.memberships(ctx, LINUS) == []  # no organization left: onboarding again


def test_people_an_invite_placed_before_memberships_keep_their_organization(people):
    ctx, top, _ = people
    table(ctx.cfg, "users").put("u_" + "c" * 24, {"email": "old@example.com", "org": "research",
                                                  "org_role": "developer", "created_at": 1})
    assert members.backfill(ctx) == 1 and members.backfill(ctx) == 0
    [row] = [m for m in table(ctx.cfg, "members").all().values() if m["uid"] == "u_" + "c" * 24]
    assert row["org"] == "research" and row["role"] == "developer"


def test_an_invite_kept_under_the_email_alone_still_reads_and_moves_on_the_next_write(people):
    ctx, top, owner = people
    table(ctx.cfg, "invites").put("linus@example.com", {"org": "research", "role": "member",
                                                        "expires_at": time.time() + 60})
    assert [i["org_id"] for i in members.invitations_for(ctx, "linus@example.com")] == ["research"]
    orgs.console_invite(ctx, owner, {"email": "linus@example.com", "org_id": top})
    assert set(table(ctx.cfg, "invites").all()) == {"linus@example.com|research", f"linus@example.com|{top}"}


def test_the_control_plane_sees_each_persons_memberships_and_deletes_a_person(tcfg):
    with TestClient(build_app(tcfg)) as c:
        c.headers["Authorization"] = f"Bearer {control_token()}"
        c.post(f"{BASE}/connect", json={"name": "plane", "gateway_id": "main"})
        side = context(tcfg)  # another replica on the same tables and organizations
        side.tenancy.connect("plane", None)
        ada = someone(side, ADA, "ada@example.com", first="Ada")
        someone(side, LINUS, "linus@example.com")
        owner = signed_in(side, ADA, "ada@example.com", ada["org"])
        orgs.console_save_org(side, owner, {"org_id": "research", "name": "Research"})
        orgs.console_invite(side, owner, {"email": "linus@example.com", "org_id": "research", "role": "developer"})
        members.accept(side, LINUS, table(tcfg, "users").get(LINUS), "research")
        orgs.console_invite(side, owner, {"email": "linus@example.com", "org_id": ada["org"]})
        seen = c.get(f"{BASE}/people/{LINUS}").json()
        assert seen["home"] == side.tenancy.home_of(LINUS) and seen["email"] == "linus@example.com"
        assert [(m["org_id"], m["relation"]) for m in seen["memberships"]] == [("research", "member")]
        assert [i["org_id"] for i in seen["invites"]] == [ada["org"]]
        assert c.get(f"{BASE}/people/u_nobody").status_code == 404
        root = side.tenancy.home_of(ADA)
        tenants = {t["org_id"]: t for t in c.get(f"{BASE}/tenants").json()["tenants"]}
        assert tenants[root]["hidden"] is True and tenants[root]["org_count"] == 2
        roles = [(m["user_id"], m["org"], m["relation"]) for m in tenants[root]["members"]]
        assert roles == [(ADA, root, "owner"), (LINUS, "research", "member")]
        reg = identity.registry(tcfg)
        identity.issue(tcfg.jwks.rsplit("/", 1)[0], "ada-agent", org=ada["org"], reg=reg, extra={"owner": ADA})
        gone = c.delete(f"{BASE}/people/{ADA}", params={"purge": True}).json()
        assert gone["deleted"] is True and set(gone["orgs"]) == {root, ada["org"], "research"}
        assert gone["orgs"][-1] == root and gone["revoked_tokens"] >= 1  # children before their parents
        assert table(tcfg, "users").get(ADA) is None
        assert not [m for m in table(tcfg, "members").all().values() if m["org"] == "research"]
        assert not [k for k in table(tcfg, "invites").all() if k.endswith(ada["org"])]
        assert not [e for e in reg.all().values() if e.get("owner") == ADA and not e["revoked_at"]]
        assert c.delete(f"{BASE}/people/{ADA}").json() == {"uid": ADA, "deleted": False}


def test_deleting_a_person_whose_organizations_hold_spaces_needs_purge(tcfg):
    with TestClient(build_app(tcfg)) as c:
        c.headers["Authorization"] = f"Bearer {control_token()}"
        c.post(f"{BASE}/connect", json={"name": "plane"})
        side = context(tcfg)
        home = someone(side, ADA, "ada@example.com")["org"]
        tcfg.spaces = {**tcfg.spaces, "ada-notes": replace(tcfg.spaces["acme-wiki"], space_id="ada-notes", org=home)}
        refused = c.delete(f"{BASE}/people/{ADA}")
        assert refused.status_code == 409 and "purge" in refused.json()["detail"]
        assert table(tcfg, "users").get(ADA) and home in tcfg.orgs


def test_billing_is_kept_when_a_push_leaves_it_out(plane):
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    billing = {"status": "active", "renews_at": "2027-01-23T00:00:00+00:00", "cancel_at": None, "manager": ADA}
    assert plane.put(f"{BASE}/orgs/initech", json={"name": "Initech", "billing": billing}).status_code == 200
    plane.put(f"{BASE}/orgs/initech", json={"plan": {"id": "pro"}})
    assert plane.get(f"{BASE}/orgs/initech").json()["billing"] == billing
    too_many = {f"k{i}": "v" for i in range(11)}
    assert plane.put(f"{BASE}/orgs/initech", json={"billing": too_many}).status_code == 400
    assert plane.put(f"{BASE}/orgs/initech", json={"billing": {"status": {"nested": 1}}}).status_code == 400


def test_registered_agents_are_the_agent_tokens_issued_here(plane, tcfg):
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    reg, folder = identity.registry(tcfg), tcfg.jwks.rsplit("/", 1)[0]
    _, first = identity.issue(folder, "cal", org="acme", reg=reg, extra={"owner": ADA})
    identity.issue(folder, "cal", org="acme", reg=reg, extra={"owner": ADA})
    identity.revoke(reg, first)
    identity.issue(folder, "ada@example.com", org="acme", reg=reg, extra={"kind": "personal"})
    identity.issue(folder, "mail", org="globex", reg=reg)
    body = plane.get(f"{BASE}/agents").json()
    found = {(r["subject"], r["org"]): r for r in body["registered"]}
    assert set(found) == {("cal", "acme"), ("mail", "globex")}  # no personal token
    cal = found[("cal", "acme")]
    assert cal["tokens_active"] == 1 and cal["tokens_total"] == 2 and cal["owner"] == ADA and not cal["revoked"]
    assert [r["subject"] for r in plane.get(f"{BASE}/agents", params={"org": "globex"}).json()["registered"]] == [
        "mail"]
    assert "agents" in body


def test_a_childs_plan_is_its_own_even_when_the_parents_changes(connected):
    top = connected.tenancy.create_tenant(ADA, {"name": "Ada"}, PRO)
    first = orgs.create_first(connected, Principal("ada@example.com"), top.org_id, "Ada")
    owner = signed_in(connected, ADA, "ada@example.com", first)
    orgs.console_save_org(connected, owner, {"org_id": "ada-team", "name": "Team"})
    connected.tenancy.put(Org(top.org_id, top.name, plan=plan_checked({"id": "basic"}), owner=ADA))
    assert connected.tenancy.plan_of("ada-team")["id"] == "free"


def test_a_tenant_never_sees_the_control_planes_own_identity(plane, tcfg):
    from .conftest import agent_headers
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    plane.put(f"{BASE}/orgs/acme", json={"name": "Acme", "plan": {"id": "pro"}})
    plane.post(f"{BASE}/orgs/acme/tokens", json={"subject": "acme-bot", "role": "admin"})
    plane.delete(f"{BASE}/orgs/acme-eu", params={"purge": False})
    admin = agent_headers(tcfg, "acme-admin", "acme", role="admin")
    plane.post("/cx/v1/search", json={"query": "onboarding"}, headers=admin)
    for path in ("/cx/v1/admin/console/agents", "/cx/v1/admin/audit?limit=500", "/cx/v1/admin/console/orgs/acme",
                 "/cx/v1/admin/console/orgs", "/cx/v1/admin/console/tokens"):
        shown = plane.get(path, headers=admin)
        assert shown.status_code == 200, (path, shown.text)
        assert "control:" not in shown.text, path
