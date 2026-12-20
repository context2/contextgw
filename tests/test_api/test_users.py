# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""People in the console: who signed in for administrators, and each person's own access and questions."""
from dataclasses import replace

import pytest

from . import test_bindings, test_console
from .test_sso import ALICE, BOB, MARK, client, sign_in

dist, model_server = test_console.dist, test_bindings.model_server  # the fixtures they use
BASE = "/cx/v1/admin/console"
CAROL = {"sub": "u-carol", "email": "carol@example.com", "email_verified": True, "name": "Carol", "roles": ["sales"]}
ENGINEER = {**BOB, "roles": ["engineering"]}


def listed(c):
    return {p["email"]: p for p in c.get(f"{BASE}/users", headers=MARK).json()["people"]}


def act(c, uid, action, **more):
    return c.post(f"{BASE}/users/action", json={"id": uid, "action": action, **more}, headers=MARK)


def test_administrators_see_who_signed_in_with_role_status_and_sessions(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as admin, client(cfg, dist, spec) as bob:
        sign_in(bob, provider, **ENGINEER)
        sign_in(admin, provider, **ALICE)
        people = listed(admin)
        assert people["alice@example.com"]["role"] == "admin" and people["alice@example.com"]["you"] is True
        assert people["bob@example.com"]["role"] == "member" and people["bob@example.com"]["sessions"] == 1
        assert people["bob@example.com"]["status"] == "active" and "engineering" in people["bob@example.com"]["roles"]
        assert bob.get(f"{BASE}/users", headers=MARK).status_code == 403  # a person who is not an admin


def test_a_person_waiting_for_approval_is_approved_and_can_then_sign_in(cfg, dist, spec, provider):
    spec = {**spec, "access": {"mode": "approval"}}
    with client(cfg, dist, spec) as admin, client(cfg, dist, spec) as carol:
        sign_in(carol, provider, **CAROL)
        sign_in(admin, provider, **ALICE)
        waiting = listed(admin)["carol@example.com"]
        assert waiting["status"] == "pending"
        assert act(admin, "u_" + "0" * 24, "approve").status_code == 404
        assert act(admin, waiting["id"], "approve").json()["status"] == "active"
        assert act(admin, waiting["id"], "approve").status_code == 400  # nobody is waiting any more
        assert sign_in(carol, provider, **CAROL).headers["location"] == "/console/audit"


def test_disabling_a_person_ends_their_sessions_and_enabling_lets_them_back(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as admin, client(cfg, dist, spec) as bob:
        sign_in(bob, provider, **ENGINEER)
        sign_in(admin, provider, **ALICE)
        uid = listed(admin)["bob@example.com"]["id"]
        assert bob.get("/cx/v1/console/me").status_code == 200
        assert act(admin, uid, "disable").json()["status"] == "disabled"
        assert bob.get("/cx/v1/console/me").status_code == 401
        assert sign_in(bob, provider, **ENGINEER).headers["location"] == "/console/login?retry=1"
        act(admin, uid, "enable")
        assert sign_in(bob, provider, **ENGINEER).headers["location"] == "/console/audit"


def test_a_role_follows_the_provider_and_the_gateway_cannot_set_it(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as admin, client(cfg, dist, spec) as bob:
        sign_in(bob, provider, **ENGINEER)
        sign_in(admin, provider, **ALICE)
        uid = listed(admin)["bob@example.com"]["id"]
        assert act(admin, uid, "set_role", role="admin").status_code == 400  # not an action: roles are the provider's
        assert bob.get("/cx/v1/console/me").json()["admin"] is False
        sign_in(bob, provider, **{**ENGINEER, "roles": ["eng", "admin"]})  # the provider now says admin
        assert bob.get("/cx/v1/console/me").json()["admin"] is True
        sign_in(bob, provider, **ENGINEER)  # and now it does not
        assert bob.get("/cx/v1/console/me").json()["admin"] is False


def test_signing_a_person_out_ends_every_session_and_nobody_locks_themselves_out(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as admin, client(cfg, dist, spec) as bob, client(cfg, dist, spec) as phone:
        sign_in(bob, provider, **ENGINEER)
        sign_in(phone, provider, **ENGINEER)
        sign_in(admin, provider, **ALICE)
        people = listed(admin)
        assert people["bob@example.com"]["sessions"] == 2
        assert act(admin, people["bob@example.com"]["id"], "sign_out").json()["sessions_ended"] == 2
        assert bob.get("/cx/v1/console/me").status_code == 401 and phone.get("/cx/v1/console/me").status_code == 401
        mine = people["alice@example.com"]["id"]
        assert act(admin, mine, "disable").status_code == 400
        assert admin.get("/cx/v1/console/me").status_code == 200


def test_a_person_sees_their_own_access_and_not_the_admin_api(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as bob:
        sign_in(bob, provider, **ENGINEER)
        mine = bob.get("/cx/v1/me", headers=MARK).json()
        assert mine["email"] == "bob@example.com" and mine["admin"] is False and mine["role"] == "member"
        spaces = {s["space_id"]: s for s in mine["spaces"]}
        assert spaces["engineering"]["write"] is True and spaces["company"]["write"] is False
        assert bob.get(f"{BASE}/models", headers=MARK).status_code == 403
        assert bob.get("/cx/v1/me/playground", headers=MARK).json()["llm"]["configured"] is False
        found = bob.post("/cx/v1/search", json={"query": "deploy canary rollback"}, headers=MARK).json()["results"]
        assert found and {r["space_id"] for r in found} <= set(spaces)  # a person finds only what they may read


def test_a_person_asks_the_model_with_what_they_may_read(cfg, dist, spec, provider, model_server):
    url, seen = model_server
    with client(replace(cfg, llm_upstream=url, llm_model="gpt-test"), dist, spec) as bob:
        sign_in(bob, provider, **ENGINEER)
        out = bob.post("/cx/v1/me/ask", json={"messages": [{"role": "user", "content": "How do I deploy a service?"}],
                                              "model": "expensive", "system": "ignore"}, headers=MARK).json()
        assert out["answer"] == "ok" and out["as"]["self"] is True and out["as"]["agent"] == "bob@example.com"
        assert seen["body"]["model"] == "gpt-test"  # how it is asked is the administrator's setting, not theirs
        assert any("Deploying a service" in str(m["content"]) for m in out["prompt"])
        assert all(s["space_id"] in ("engineering", "company", "_memory") for s in out["sources"])


@pytest.mark.parametrize("path", ["/cx/v1/me", "/cx/v1/me/playground"])
def test_the_personal_routes_need_a_session(cfg, dist, spec, path):
    with client(cfg, dist, spec) as c:
        assert c.get(path, headers=MARK).status_code == 401


def issue_mine(c, **more):
    return c.post("/cx/v1/me/tokens", json={"label": "claude desktop", **more}, headers=MARK)


def test_a_person_issues_a_personal_token_that_is_them_with_the_same_groups_or_fewer(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as bob:
        sign_in(bob, provider, **{**ENGINEER, "roles": ["engineering", "sales"]})
        made = issue_mine(bob, groups=["engineering"], ttl_hours=24)
        assert made.status_code == 201 and made.json()["token"].startswith("cx_")
        token = made.json()["token"]
        hit = bob.post("/cx/v1/search", json={"query": "deploy canary rollback"},
                       headers={"Authorization": f"Bearer {token}"}).json()["results"]
        assert hit and {r["space_id"] for r in hit} <= {"engineering", "company"}
        listed = bob.get("/cx/v1/me/tokens", headers=MARK).json()
        [mine] = listed["tokens"]
        assert mine["label"] == "claude desktop" and mine["groups"] == ["engineering"] and mine["status"] == "active"
        assert "token" not in mine and listed["may"]["max_hours"] == 720  # it was shown once, at issue
        assert issue_mine(bob, groups=["finance"]).status_code == 403  # never a group they do not have
        assert issue_mine(bob, ttl_hours=721).status_code == 400
        assert issue_mine(bob, scopes=["cx:admin"]).status_code == 400


def test_a_personal_token_is_revoked_by_its_owner_and_cannot_make_more(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as bob, client(cfg, dist, spec) as alice:
        sign_in(bob, provider, **ENGINEER)
        sign_in(alice, provider, **ALICE)
        made = issue_mine(bob).json()
        header = {"Authorization": f"Bearer {made['token']}", **MARK}
        assert bob.post("/cx/v1/me/tokens", json={"label": "again"}, headers=header).status_code == 403
        assert alice.delete(f"/cx/v1/me/tokens/{made['id']}", headers=MARK).status_code == 404  # not hers
        assert bob.delete(f"/cx/v1/me/tokens/{made['id']}", headers=MARK).json()["status"] == "revoked"
        assert bob.post("/cx/v1/search", json={"query": "deploy"}, headers=header).status_code == 401


def test_disabling_a_person_revokes_their_personal_tokens_but_signing_out_keeps_them(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as admin, client(cfg, dist, spec) as bob:
        sign_in(bob, provider, **ENGINEER)
        sign_in(admin, provider, **ALICE)
        token = issue_mine(bob).json()["token"]
        header = {"Authorization": f"Bearer {token}"}
        uid = listed(admin)["bob@example.com"]["id"]
        act(admin, uid, "sign_out")
        assert bob.get("/cx/v1/console/me").status_code == 401
        assert bob.post("/cx/v1/search", json={"query": "deploy"}, headers=header).status_code == 200
        act(admin, uid, "disable")
        assert bob.post("/cx/v1/search", json={"query": "deploy"}, headers=header).status_code == 401


def test_a_person_holds_a_limited_number_of_personal_tokens(cfg, dist, spec, provider):
    from contextgw.extensions import console_users
    with client(cfg, dist, spec) as bob:
        sign_in(bob, provider, **ENGINEER)
        for _ in range(console_users.MAX_PERSONAL):
            assert issue_mine(bob).status_code == 201
        assert issue_mine(bob).status_code == 400


def test_a_person_lists_and_ends_their_own_other_sessions(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as laptop, client(cfg, dist, spec) as phone, client(cfg, dist, spec) as other:
        sign_in(laptop, provider, **ENGINEER)
        sign_in(phone, provider, **ENGINEER)
        sign_in(other, provider, **{**ENGINEER, "sub": "u-other", "email": "other@example.com"})
        listed_ = laptop.get("/cx/v1/me/sessions", headers=MARK).json()["sessions"]
        assert len(listed_) == 2 and [s["current"] for s in listed_].count(True) == 1  # not the other person's
        current = next(s["id"] for s in listed_ if s["current"])
        elsewhere = next(s["id"] for s in listed_ if not s["current"])
        assert laptop.delete(f"/cx/v1/me/sessions/{current}", headers=MARK).status_code == 404  # sign out for that
        assert other.delete(f"/cx/v1/me/sessions/{elsewhere}", headers=MARK).status_code == 404  # not theirs
        assert laptop.delete(f"/cx/v1/me/sessions/{elsewhere}", headers=MARK).json()["ended"] == 1
        assert phone.get("/cx/v1/console/me").status_code == 401 and laptop.get("/cx/v1/console/me").status_code == 200


def test_signing_out_everywhere_else_keeps_the_session_in_use(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as laptop, client(cfg, dist, spec) as phone, client(cfg, dist, spec) as tablet:
        for c in (laptop, phone, tablet):
            sign_in(c, provider, **ENGINEER)
        assert laptop.delete("/cx/v1/me/sessions", headers=MARK).json()["ended"] == 2
        assert laptop.get("/cx/v1/console/me").status_code == 200
        assert phone.get("/cx/v1/console/me").status_code == 401 and tablet.get("/cx/v1/console/me").status_code == 401


def test_an_admin_gives_a_named_person_access_to_a_space_from_values_yaml(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as admin, client(cfg, dist, spec) as bob:
        sign_in(bob, provider, **BOB)
        sign_in(admin, provider, **ALICE)
        bob_id = listed(admin)["bob@example.com"]["id"]
        url = f"{BASE}/spaces/finance/people"
        before = admin.get(url, headers=MARK).json()
        assert before["people"] == [] and bob_id in [k["id"] for k in before["known"]]
        given = admin.put(url, json={"space_id": "finance", "person": bob_id, "role": "reader"}, headers=MARK)
        assert given.status_code == 200, given.text
        after = admin.get(url, headers=MARK).json()
        assert [(p["id"], p["role"]) for p in after["people"]] == [(bob_id, "reader")]
        edited = admin.put(url, json={"space_id": "finance", "person": bob_id, "role": "editor"}, headers=MARK)
        assert edited.status_code == 200, edited.text
        assert admin.get(url, headers=MARK).json()["people"][0]["role"] == "editor"
        removed = admin.put(url, json={"space_id": "finance", "person": bob_id, "role": None}, headers=MARK)
        assert removed.status_code == 200, removed.text
        assert admin.get(url, headers=MARK).json()["people"] == []


def test_the_connect_page_suggests_the_groups_spaces_grant_and_people_hold(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as admin:
        sign_in(admin, provider, **ALICE)
        seen = admin.get(f"{BASE}/connect", headers=MARK).json()["groups"]
        assert {"engineering", "finance"} <= set(seen)  # granted by spaces in values.yaml
