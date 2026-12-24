# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Groups an organization makes: people, agents and groups inside groups, used in space access and nowhere else."""
import pytest

from contextgw.core.model import ContextgwError, Principal, request_id
from contextgw.extensions import console as console_ext
from contextgw.extensions import console_groups as groups
from contextgw.extensions import console_members as members
from contextgw.extensions import console_orgs as orgs
from contextgw.extensions import console_spaces as spaces
from contextgw.guardrails import identity
from contextgw.providers.users import table
from contextgw.tenancy.control import plan_checked

from .conftest import agent_headers, context, signed_in

ADA, LINUS, BOB = "u_" + "a" * 24, "u_" + "1" * 24, "u_" + "b" * 24
PRO = plan_checked({"id": "pro", "limits": {"orgs": 5, "spaces": 50}})
BASE = "/cx/v1/admin/console/groups"


def someone(ctx, uid: str, email: str, first: str | None = None) -> dict:
    record = {"iss": "https://idp", "sub": uid[2:8], "email": email, "subject": email, "name": email.split("@")[0],
              "role": "admin", "status": "active", "created_at": 1}
    table(ctx.cfg, "users").put(uid, record)
    top = ctx.tenancy.create_tenant(uid, record, PRO)
    org = orgs.create_first(ctx, Principal(email), top.org_id, first) if first else top.org_id
    table(ctx.cfg, "users").update(uid, org=org, home=top.org_id, tenant_owner=True)
    return table(ctx.cfg, "users").get(uid)


@pytest.fixture
def two(connected):
    """Ada's organization with Linus as a member and an agent `cal`; Bob's organization with an agent `dot`."""
    ctx = connected
    ada, bob = someone(ctx, ADA, "ada@example.com", "Ada"), someone(ctx, BOB, "bob@example.com", "Bob")
    someone(ctx, LINUS, "linus@example.com")
    members.join(ctx, LINUS, ada["org"], "member", None)
    folder, reg = ctx.cfg.jwks.rsplit("/", 1)[0], identity.registry(ctx.cfg)
    identity.issue(folder, "cal", org=ada["org"], reg=reg)
    identity.issue(folder, "dot", org=bob["org"], reg=reg)
    return (ctx, ada["org"], signed_in(ctx, ADA, "ada@example.com", ada["org"]), bob["org"],
            signed_in(ctx, BOB, "bob@example.com", bob["org"]))


def make(ctx, who, name, **members_of):
    return groups.console_create_group(ctx, who, {"name": name, **members_of})


def test_an_admin_creates_lists_changes_and_deletes_a_group(two):
    ctx, _, ada, _, _ = two
    assert make(ctx, ada, "core", users=["linus@example.com"], agents=["cal"])["created"]
    [listed] = groups.console_groups(ctx, ada, {})["groups"]
    assert (listed["name"], listed["members"], listed["users"], listed["agents"]) == (
        "core", 2, ["linus@example.com"], ["cal"])
    groups.console_update_group(ctx, ada, {"name": "core", "description": "On call", "users": []})
    assert groups.console_group(ctx, ada, {"name": "core"})["description"] == "On call"
    with pytest.raises(ContextgwError) as e:
        make(ctx, ada, "core")
    assert e.value.code == "conflict"
    assert groups.console_delete_group(ctx, ada, {"name": "core"})["deleted"]
    assert groups.console_groups(ctx, ada, {})["groups"] == []


def test_a_name_is_checked_and_only_an_admin_changes_groups(two):
    ctx, org, ada, _, _ = two
    for bad in ("x", "has space", "a" * 41, "choices"):
        with pytest.raises(ContextgwError):
            make(ctx, ada, bad)
    member = Principal("linus@example.com", role="member", org=org)
    with pytest.raises(ContextgwError) as e:
        make(ctx, member, "core")
    assert e.value.code == "forbidden"


def test_groups_nest_and_a_cycle_is_refused_in_plain_words(two):
    ctx, _, ada, _, _ = two
    make(ctx, ada, "core", users=["linus@example.com"])
    make(ctx, ada, "eng", groups=["core"])
    with pytest.raises(ContextgwError) as e:
        groups.console_update_group(ctx, ada, {"name": "core", "groups": ["eng"]})
    assert "cannot contain itself" in e.value.message
    assert groups.member_of(ctx.cfg, ada.org, "linus@example.com") == ["core", "eng"]


def test_depth_and_size_are_capped(two):
    ctx, _, ada, _, _ = two
    make(ctx, ada, "g1")
    for n in range(2, 6):
        make(ctx, ada, f"g{n}", groups=[f"g{n - 1}"])
    with pytest.raises(ContextgwError) as e:
        make(ctx, ada, "g6", groups=["g5"])
    assert "at most 5 deep" in e.value.message
    with pytest.raises(ContextgwError):
        make(ctx, ada, "big", users=[f"p{i}@example.com" for i in range(201)])
    for n in range(groups.MAX_GROUPS - 5):
        make(ctx, ada, f"x{n}")
    with pytest.raises(ContextgwError) as e:
        make(ctx, ada, "one-too-many")
    assert "at most 50 groups" in e.value.message


def test_space_access_through_a_group_and_through_a_sub_group(two):
    ctx, org, ada, _, _ = two
    make(ctx, ada, "core", users=["linus@example.com"])
    make(ctx, ada, "eng", groups=["core"])
    spaces.console_create_space(ctx, ada, {"space_id": "ada-docs", "name": "Docs", "read": ["group:eng"],
                                           "write": ["group:core"]})
    linus = Principal("linus@example.com", org=org, kind="session")
    cal = Principal("cal", org=org)
    assert ctx.policy.allows(linus, "ada-docs", "read") and ctx.policy.allows(linus, "ada-docs", "write")
    assert not ctx.policy.allows(cal, "ada-docs", "read")
    groups.console_update_group(ctx, ada, {"name": "eng", "groups": ["core"], "agents": ["cal"]})
    assert ctx.policy.allows(cal, "ada-docs", "read") and not ctx.policy.allows(cal, "ada-docs", "write")
    groups.console_update_group(ctx, ada, {"name": "core", "users": []})
    assert not ctx.policy.allows(linus, "ada-docs", "read")


def test_deleting_a_group_takes_it_off_spaces_unless_no_reader_would_be_left(two):
    ctx, _, ada, _, _ = two
    make(ctx, ada, "eng", users=["linus@example.com"])
    spaces.console_create_space(ctx, ada, {"space_id": "ada-docs", "name": "Docs", "read": ["group:eng"]})
    with pytest.raises(ContextgwError) as e:
        groups.console_delete_group(ctx, ada, {"name": "eng"})
    assert "no reader left" in e.value.message
    spaces.console_update_space(ctx, ada, {**spaces._current(ctx, "ada-docs"),
                                           "read": ["group:eng", "user:ada@example.com"]})
    assert groups.console_delete_group(ctx, ada, {"name": "eng"})["spaces"] == ["ada-docs"]
    assert "group:eng" not in ctx.cfg.spaces["ada-docs"].read


def test_a_customer_picks_only_its_own_groups_people_and_agents(two):
    ctx, org, ada, _, _ = two
    make(ctx, ada, "eng", users=["linus@example.com"])
    found = groups.console_group_choices(ctx, ada, {})
    assert found["tenant"] and found["groups"] == ["eng"] and found["agents"] == ["cal"]
    assert sorted(u["subject"] for u in found["users"]) == ["ada@example.com", "linus@example.com"]
    groups.check_grants(ctx, ada, org, ["group:eng", "user:linus@example.com", "agent:linus@example.com",
                                        "agent:cal"])
    for bad in (["*"], ["role:admin"], ["group:ops"], ["user:bob@example.com"], ["agent:dot"]):
        with pytest.raises(ContextgwError):
            groups.check_grants(ctx, ada, org, bad)
    with pytest.raises(ContextgwError):
        spaces.console_create_space(ctx, ada, {"space_id": "open", "name": "Open", "read": ["*"]})
    with pytest.raises(ContextgwError):
        console_ext.console_create_token(ctx, ada, {"subject": "bot", "groups": ["ops"]})


def test_a_tenant_never_sees_or_uses_another_tenants_groups(two):
    ctx, _, ada, _, bob = two
    make(ctx, ada, "eng", users=["linus@example.com"], agents=["cal"])
    assert groups.console_groups(ctx, bob, {})["groups"] == []
    with pytest.raises(ContextgwError) as e:
        groups.console_group(ctx, bob, {"name": "eng"})
    assert e.value.code == "not_found"
    for kind, who in (("users", "linus@example.com"), ("agents", "cal"), ("groups", "eng")):
        with pytest.raises(ContextgwError):
            make(ctx, bob, "mine", **{kind: [who]})
    make(ctx, bob, "eng", agents=["dot"])  # the same name in another organization is its own group
    assert groups.console_group(ctx, ada, {"name": "eng"})["agents"] == ["cal"]
    spaces.console_create_space(ctx, ada, {"space_id": "ada-docs", "name": "Docs", "read": ["group:eng"]})
    assert not ctx.policy.allows(Principal("dot", org=bob.org), "ada-docs", "read")


def test_the_api_isolates_tenants(plane, tcfg):
    plane.post("/cx/v1/control/connect", json={"name": "plane"})
    acme = agent_headers(tcfg, "acme-admin", "acme", role="admin")
    globex = agent_headers(tcfg, "globex-admin", "globex", role="admin")
    made = plane.post(BASE, json={"name": "eng", "agents": ["acme-admin"]}, headers=acme)
    assert made.status_code == 201, made.text
    assert [g["name"] for g in plane.get(BASE, headers=acme).json()["groups"]] == ["eng"]
    assert plane.put(f"{BASE}/eng", json={"name": "eng", "description": "Builders"}, headers=acme).status_code == 200
    assert plane.get(f"{BASE}/eng", headers=acme).json()["description"] == "Builders"
    assert plane.get(BASE, headers=globex).json()["groups"] == []
    assert plane.get(f"{BASE}/eng", headers=globex).status_code == 404
    assert plane.delete(f"{BASE}/eng", headers=globex).status_code == 404
    assert plane.post(BASE, json={"name": "x1", "agents": ["acme-admin"]}, headers=globex).status_code == 400
    assert plane.get(f"{BASE}/choices", headers=globex).json()["agents"] == ["globex-admin"]
    assert plane.delete(f"{BASE}/eng", headers=acme).status_code == 200


def sightings(cfg):
    """Ada signs in and calls; the agent cal calls."""
    ctx = context(cfg)
    table(cfg, "users").put(ADA, {"sub": "ada", "email": "ada@example.com", "subject": "ada@example.com",
                                  "status": "active"})
    for who in (Principal("ada@example.com", kind="session"), Principal("cal")):
        ctx._audit(request_id(), who, "search", [])
    return ctx


def test_self_hosted_suggestions_name_people_as_users_and_keep_sightings(tcfg):
    ctx = sightings(tcfg)
    listed = console_ext.console_grants(ctx, Principal("ops", role="admin"), {})["grants"]
    found = {g["grant"]: g["from"] for g in listed}
    assert found.get("agent:cal") == "activity" and found.get("user:ada@example.com") == "activity"
    assert "agent:ada@example.com" not in found
    assert groups.console_group_choices(ctx, Principal("ops", role="admin"), {})["tenant"] is False


def test_a_customer_sees_no_sightings(two):
    ctx, _, ada, _, _ = two
    ctx._audit(request_id(), Principal("ghost", org=ada.org), "search", [])
    found = console_ext.console_grants(ctx, ada, {})["grants"]
    assert all(g["from"] != "activity" for g in found)


def test_a_customers_agents_list_shows_only_registered_agents(plane, tcfg):
    plane.post("/cx/v1/control/connect", json={"name": "plane"})
    admin = agent_headers(tcfg, "acme-admin", "acme", role="admin")
    context(tcfg)._audit(request_id(), Principal("ghost-bot", org="acme"), "search", [])
    shown = [a["agent"] for a in plane.get("/cx/v1/admin/console/agents", headers=admin).json()["agents"]]
    assert "acme-admin" in shown and "ghost-bot" not in shown


def test_a_self_hosted_agents_list_keeps_agents_seen_calling(tclient, tcfg):
    admin = agent_headers(tcfg, "ops-bot", None, role="admin")
    context(tcfg)._audit(request_id(), Principal("ghost-bot"), "search", [])
    shown = [a["agent"] for a in tclient.get("/cx/v1/admin/console/agents", headers=admin).json()["agents"]]
    assert "ghost-bot" in shown
