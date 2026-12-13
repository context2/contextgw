# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Roles: what each may manage, who may change whose role, and that a role never opens a space."""
from dataclasses import replace

import pytest

from contextgw.core.model import ContextgwError, Principal
from contextgw.extensions import console_users as users
from contextgw.extensions import sso
from contextgw.guardrails import identity, roles
from contextgw.providers.users import table
from contextgw.services.context import Context

from ..test_api import test_console
from ..test_api.test_console import BASE, app_for

dist = test_console.dist


def person(role):
    return Principal(role or "nobody", None, role=role)


def test_each_role_holds_what_the_one_below_holds():
    order = [roles.MEMBER, roles.DEVELOPER, roles.ADMIN, roles.OWNER]
    for lower, higher in zip(order, order[1:], strict=False):
        assert roles.permissions(lower) < roles.permissions(higher)
    assert roles.normal("user") == roles.MEMBER and roles.normal("root") is None


def test_only_admins_and_owners_are_admins_and_only_owners_delete_organizations():
    assert not identity.is_admin(person("developer")) and not identity.is_admin(person("member"))
    assert identity.is_admin(person("admin")) and identity.is_admin(person("owner"))
    assert identity.has(person("owner"), "orgs:delete") and not identity.has(person("admin"), "orgs:delete")
    assert identity.has(person("developer"), "spaces:create") and not identity.has(person("developer"), "users:manage")


def test_a_token_limited_away_from_admin_holds_no_admin_permission():
    limited = Principal("ops", None, scopes=("cx:read",), role="admin")
    assert not identity.has(limited, "users:manage") and identity.has(limited, "me:view")


def test_a_provider_role_named_like_a_gateway_role_gives_the_highest_one():
    spec = {"access": {"mode": "auto"}}
    assert sso.decide(spec, None, "a@x.io", True, ["developer", "admin"])[1] == "admin"
    assert sso.decide(spec, None, "a@x.io", True, ["owner", "admin"])[1] == "owner"
    assert sso.decide(spec, None, "a@x.io", True, ["engineering"])[1] == "member"
    assert sso.decide(spec, {"role_override": "developer"}, "a@x.io", True, ["admin"])[1] == "developer"


IDS = {"u_" + f"{n:024x}": role for n, role in enumerate(("owner", "admin", "developer", "member"), 1)}
OWNER, ADMIN, DEV, MEMBER = IDS


@pytest.fixture
def people(cfg):
    ctx = Context(cfg, None)
    table_ = table(cfg, "users")
    for uid, role in IDS.items():
        table_.put(uid, {"sub": uid, "email": f"{role}@x.io", "role": role, "status": "active", "roles": []})
    return ctx, table_


def change(ctx, caller, uid, role):
    return users.console_user_action(ctx, caller, {"id": uid, "action": "set_role", "role": role})


def test_nobody_hands_out_a_role_above_their_own_and_owners_are_changed_only_by_owners(people):
    ctx, _ = people
    with pytest.raises(ContextgwError, match="only an owner"):
        change(ctx, person("admin"), MEMBER, "owner")
    with pytest.raises(ContextgwError, match="only an owner"):
        change(ctx, person("admin"), OWNER, "member")
    assert change(ctx, person("admin"), MEMBER, "developer")["id"] == MEMBER
    assert change(ctx, person("owner"), MEMBER, "admin")["id"] == MEMBER


def test_the_last_owner_cannot_be_demoted(people):
    ctx, table_ = people
    with pytest.raises(ContextgwError, match="last owner"):
        change(ctx, person("owner"), OWNER, "admin")
    table_.put("u_" + "f" * 24, {"sub": "o2", "email": "o2@x.io", "role": "owner", "status": "active", "roles": []})
    assert change(ctx, person("owner"), OWNER, "admin")["id"] == OWNER


def test_a_developer_issues_tokens_only_within_their_own_access(cfg, dist, auth):
    dev = auth("dev-1", role="developer", groups=["engineering"])
    with app_for(cfg, dist) as c:
        ok = c.post(f"{BASE}/tokens", json={"subject": "bot", "groups": ["engineering"], "ttl_hours": 1}, headers=dev)
        assert ok.status_code == 201, ok.text
        wider = c.post(f"{BASE}/tokens", json={"subject": "bot", "groups": ["finance"], "ttl_hours": 1}, headers=dev)
        assert wider.status_code == 403
        admin_scope = c.post(f"{BASE}/tokens", json={"subject": "bot", "groups": [], "ttl_hours": 1,
                                                      "scopes": ["cx:admin"]}, headers=dev)
        assert admin_scope.status_code == 403
        assert c.get(f"{BASE}/tokens", headers=dev).status_code == 403  # listing every token is an admin's
        assert c.get(f"{BASE}/users", headers=dev).status_code == 403


def test_a_member_reaches_no_admin_endpoint(cfg, dist, auth):
    member = auth("m-1", role="member")
    with app_for(cfg, dist) as c:
        for path in ("users", "tokens", "guardrails", "agents", "orgs"):
            assert c.get(f"{BASE}/{path}", headers=member).status_code == 403, path


def test_giving_a_person_a_space_by_name_writes_grants_and_a_role_never_opens_one(cfg, dist, auth):
    admin, dev = auth("ops", role="admin"), auth("dev-1", role="developer")
    table(replace(cfg), "users").put("u1", {"sub": "u1", "email": "carol@x.io", "name": "Carol", "role": "member",
                                          "status": "active", "roles": []})
    with app_for(cfg, dist) as c:
        space = next(iter(cfg.spaces))
        assert c.get(f"{BASE}/spaces/{space}/people", headers=dev).status_code == 403  # a developer role opens nothing
        given = c.put(f"{BASE}/spaces/{space}/people", json={"space_id": space, "person": "u1", "role": "editor"},
                      headers=admin)
        assert given.status_code == 200, given.text
        listed = c.get(f"{BASE}/spaces/{space}/people", headers=admin).json()
        assert [(x["email"], x["role"]) for x in listed["people"]] == [("carol@x.io", "editor")]
        shown = c.get(f"{BASE}/spaces/{space}", headers=admin).json()
        assert "agent:carol@x.io" in shown["read"] and "agent:carol@x.io" in shown["write"]
        reader = c.put(f"{BASE}/spaces/{space}/people", json={"space_id": space, "person": "u1", "role": "reader"},
                       headers=admin).json()
        assert reader["role"] == "reader"
        shown = c.get(f"{BASE}/spaces/{space}", headers=admin).json()
        assert "agent:carol@x.io" in shown["read"] and "agent:carol@x.io" not in shown["write"]
        gone = c.put(f"{BASE}/spaces/{space}/people", json={"space_id": space, "person": "u1", "role": None},
                     headers=admin)
        assert gone.status_code == 200
        shown = c.get(f"{BASE}/spaces/{space}", headers=admin).json()
        assert "agent:carol@x.io" not in shown["read"]


def test_a_developer_cannot_mint_a_token_that_borrows_a_name_with_access_they_lack(cfg, dist, auth):
    dev = auth("dev-1", role="developer", groups=[])
    admin = auth("ops", role="admin")
    private = next(s for s, v in cfg.spaces.items() if "*" not in v.read)  # one a groupless developer cannot read
    person_id = "u_" + "a" * 24
    table(replace(cfg), "users").put(person_id, {
        "sub": "helper", "email": "helper@x.io", "name": "H", "role": "member", "status": "active", "roles": []})
    with app_for(cfg, dist) as c:
        c.put(f"{BASE}/spaces/{private}/people", json={"space_id": private, "person": person_id, "role": "reader"},
              headers=admin)
        mint = c.post(f"{BASE}/tokens", json={"subject": "helper@x.io", "groups": [], "ttl_hours": 1}, headers=dev)
        assert mint.status_code == 403, mint.text  # that name is granted a space the developer cannot read
        acting = c.post(f"{BASE}/tokens", json={"subject": "fresh-bot", "act": "alice", "groups": [], "ttl_hours": 1},
                        headers=dev)
        assert acting.status_code == 403
        assert c.post(f"{BASE}/tokens", json={"subject": "fresh-bot", "groups": [], "ttl_hours": 1},
                      headers=dev).status_code == 201
