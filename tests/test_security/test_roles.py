# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Roles: what each may manage, who may change whose role, and that a role never opens a space."""
from dataclasses import replace

from contextgw.core.model import Principal
from contextgw.extensions import sso
from contextgw.guardrails import identity, roles
from contextgw.providers.users import table

from ..test_api import test_console
from ..test_api.test_console import BASE, app_for

dist = test_console.dist


def person(role):
    return Principal(role or "nobody", None, role=role)


def test_each_role_holds_what_the_one_below_holds():
    order = [roles.MEMBER, roles.DEVELOPER, roles.ADMIN]
    for lower, higher in zip(order, order[1:], strict=False):
        assert roles.permissions(lower) < roles.permissions(higher)
    assert roles.normal("user") == roles.MEMBER and roles.normal("owner") == roles.ADMIN
    assert roles.normal("root") is None
    assert roles.ROLES == ("admin", "developer", "member")


def test_only_admins_are_admins():
    assert not identity.is_admin(person("developer")) and not identity.is_admin(person("member"))
    assert identity.is_admin(person("admin")) and identity.is_admin(person("owner"))  # `owner` is an admin
    assert identity.has(person("developer"), "spaces:create") and not identity.has(person("developer"), "users:manage")


def test_a_token_limited_away_from_admin_holds_no_admin_permission():
    limited = Principal("ops", None, scopes=("cx:read",), role="admin")
    assert not identity.has(limited, "users:manage") and identity.has(limited, "me:view")


def test_a_provider_role_named_like_a_gateway_role_gives_the_highest_one():
    spec = {"access": {"mode": "auto"}}
    assert sso.decide(spec, None, "a@x.io", True, ["developer", "admin"])[1] == "admin"
    assert sso.decide(spec, None, "a@x.io", True, ["owner"])[1] == "admin"  # `owner` was an admin with nothing more
    assert sso.decide(spec, None, "a@x.io", True, ["engineering"])[1] == "member"
    assert sso.decide(spec, {"role": "admin"}, "a@x.io", True, ["engineering"])[1] == "member"  # at each sign-in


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
        assert c.get(f"{BASE}/connect", headers=dev).status_code == 200  # the Connect page opens for who may issue
        assert c.get(f"{BASE}/tokens", headers=dev).status_code == 403  # listing every token is an admin's
        assert c.get(f"{BASE}/users", headers=dev).status_code == 403


def test_a_member_reaches_no_admin_endpoint(cfg, dist, auth):
    member = auth("m-1", role="member")
    with app_for(cfg, dist) as c:
        for path in ("users", "tokens", "guardrails"):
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


def test_the_connector_forms_are_offered_to_those_who_may_create_spaces_only(cfg, dist, auth):
    with app_for(cfg, dist) as c:
        answers = {role: c.get(f"{BASE}/connector-types", headers=auth(f"{role}-1", role=role))
                   for role in ("admin", "developer", "member")}
    assert [answers[r].status_code for r in ("admin", "developer", "member")] == [200, 200, 403]
    found = answers["admin"].json()["types"]
    assert {t["type"] for t in found} >= {"linear", "salesforce", "r2", "email"}
    assert next(t for t in found if t["type"] == "linear")["fields"][0] == {
        "key": "token", "label": "API key", "kind": "secret", "placeholder": "env:NAME", "optional": False}


def _token(c, who, subject):
    return c.post(f"{BASE}/tokens", json={"subject": subject, "groups": [], "ttl_hours": 1}, headers=who).status_code


def test_a_member_runs_only_the_agents_they_issued(cfg, dist, auth):
    alice = auth("alice", role="member", groups=["engineering"])
    bob = auth("bob", role="member", groups=["engineering"])
    with app_for(cfg, dist) as c:
        assert _token(c, alice, "alice-bot") == 201 and _token(c, bob, "bob-bot") == 201
        mine = {a["agent"] for a in c.get(f"{BASE}/agents", headers=alice).json()["agents"]}
        assert "bob-bot" not in mine
        assert c.get(f"{BASE}/agents/bob-bot/history", headers=alice).status_code == 403
        assert c.get(f"{BASE}/agents/alice-bot/history", headers=alice).status_code == 200
        assert c.get(f"{BASE}/tokens", headers=alice).status_code == 403


def test_a_developer_manages_every_agent_but_only_the_spaces_they_may_write(cfg, dist, auth):
    admin = auth("ops", role="admin")
    dev = auth("dev-1", role="developer", groups=["engineering"])
    with app_for(cfg, dist) as c:
        assert _token(c, admin, "someone-bot") == 201
        assert c.get(f"{BASE}/agents/someone-bot/history", headers=dev).status_code == 200
        assert c.get(f"{BASE}/spaces/finance", headers=dev).status_code == 403  # no write access there
        space = {"space_id": "mine", "name": "Mine", "read": ["group:engineering"]}
        assert c.post(f"{BASE}/spaces", json=space, headers=dev).status_code == 201
        assert c.get(f"{BASE}/spaces/mine", headers=dev).status_code == 200  # the maker may write it
        assert c.delete(f"{BASE}/spaces/mine", headers=dev).status_code == 403  # deleting is an admin's
        persona = {"query": "x", "agent": "someone-bot"}
        assert c.post(f"{BASE}/playground/search", json=persona, headers=dev).status_code == 403


def test_a_member_cannot_widen_their_agent_through_a_regrant(cfg, dist, auth):
    alice = auth("alice", role="member", groups=["engineering"])
    with app_for(cfg, dist) as c:
        made = {"subject": "alice-bot", "groups": ["engineering"], "ttl_hours": 1}
        assert c.post(f"{BASE}/tokens", json=made, headers=alice).status_code == 201
        wider = {"agent": "alice-bot", "groups": ["engineering", "finance"], "scopes": [], "ttl_hours": 1}
        assert c.put(f"{BASE}/agents/grant", json=wider, headers=alice).status_code == 403
        admin_scope = {"agent": "alice-bot", "groups": ["engineering"], "scopes": ["cx:*"], "ttl_hours": 1}
        assert c.put(f"{BASE}/agents/grant", json=admin_scope, headers=alice).status_code == 403
        same = {"agent": "alice-bot", "groups": ["engineering"], "scopes": ["cx:search"], "ttl_hours": 1}
        assert c.put(f"{BASE}/agents/grant", json=same, headers=alice).status_code == 200


def test_a_member_cannot_act_for_a_user_and_a_developer_sees_apps(cfg, dist, auth):
    member, dev = auth("m-1", role="member"), auth("dev-1", role="developer")
    with app_for(cfg, dist) as c:
        asked = {"subject": "bot", "groups": [], "ttl_hours": 1, "act": "alice"}
        assert c.post(f"{BASE}/tokens", json=asked, headers=member).status_code == 403
        assert c.get(f"{BASE}/oauth/apps", headers=dev).status_code == 200
        assert c.get(f"{BASE}/oauth/apps", headers=member).status_code == 403


def test_the_graph_shows_only_what_the_callers_own_grants_reach(sctx):
    from contextgw.core.model import Principal
    admin = Principal("ops", None, (), (), role="admin")
    shown = {s["space_id"] for s in sctx.graph(admin, {"spaces": None})["spaces"]}
    assert shown == {s for s in sctx.cfg.spaces if sctx.policy.allows(admin, s, "read")}
