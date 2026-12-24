# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Single sign-on: people sign in with an OpenID Connect application and get a session the gateway issues."""
import json
import time
import urllib.parse
from dataclasses import replace
from pathlib import Path

import pytest

from contextgw.extensions import sso
from contextgw.providers.users import table

from . import test_console
from .test_console import app_for

dist = test_console.dist
MARK = {"X-CX-Console": "1"}


def client(cfg, dist, spec):
    return app_for(replace(cfg, sso=spec), dist)


def sign_in(c, provider, next="/console/audit", **claims):
    r = c.get("/console/login", params={"next": next}, follow_redirects=False)
    assert r.status_code == 303, r.text
    code, state = provider.authorize(r.headers["location"], **claims)
    return c.get("/console/callback", params={"code": code, "state": state}, follow_redirects=False)


ALICE = {"sub": "u-alice", "email": "alice@example.com", "email_verified": True, "name": "Alice",
         "roles": ["admin"]}
BOB = {"sub": "u-bob", "email": "bob@example.com", "email_verified": True, "name": "Bob", "roles": ["eng"]}


def test_login_sends_the_person_to_the_provider_with_pkce_state_and_nonce(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        r = c.get("/console/login", follow_redirects=False)
    query = {k: v[0] for k, v in urllib.parse.parse_qs(urllib.parse.urlsplit(r.headers["location"]).query).items()}
    assert r.headers["location"].startswith(f"{provider.url}/authorize?")
    assert (query["response_type"], query["client_id"]) == ("code", "console")
    assert query["scope"] == "openid profile email"
    assert query["code_challenge_method"] == "S256" and query["state"] and query["nonce"]
    assert query["redirect_uri"] == "http://testserver/console/callback"
    assert "httponly" in r.headers["set-cookie"].lower() and "contextgw_login" in r.headers["set-cookie"]


def test_an_admin_signs_in_and_reaches_the_console_with_a_session(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        r = sign_in(c, provider, **ALICE)
        assert r.status_code == 303 and r.headers["location"] == "/console/audit"
        me = c.get("/cx/v1/console/me").json()
        assert me["email"] == "alice@example.com" and me["admin"] is True and me["role"] == "admin"
        assert "groups" not in me  # a role is not a group
        assert c.get("/cx/v1/admin/status", headers=MARK).status_code == 200  # the cookie is the bearer token
        listed = c.get("/cx/v1/admin/console/tokens", headers=MARK).json()["tokens"]
        assert all(t.get("kind") != "session" for t in listed)  # sessions are not agent tokens
        saved = table(replace(cfg, sso=spec), "users").all()
        [person] = saved.values()
        assert person["email"] == "alice@example.com" and person["status"] == "active" and person["role"] == "admin"


def test_a_person_without_an_admin_role_gets_a_user_session(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **BOB)
        me = c.get("/cx/v1/console/me").json()
        assert me["admin"] is False and me["role"] == "member"
        assert c.get("/cx/v1/admin/status", headers=MARK).status_code == 403


def test_a_session_ends_when_it_is_signed_out_and_the_provider_is_told(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **ALICE)
        assert c.post("/cx/v1/console/logout").status_code == 403  # the console's header is required
        out = c.post("/cx/v1/console/logout", headers=MARK).json()
        assert out["redirect"].startswith(f"{provider.url}/logout?") and "client_id=console" in out["redirect"]
        back = "post_logout_redirect_uri=http%3A%2F%2Ftestserver%2Fconsole%2F"  # the console sends them on to sign in
        assert back in out["redirect"]
        assert c.get("/cx/v1/console/me").status_code == 401


def test_a_session_token_is_refused_once_signed_out_even_if_kept(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **ALICE)
        kept = c.cookies.get("contextgw_console")
        c.post("/cx/v1/console/logout", headers=MARK)
        assert c.get("/cx/v1/admin/status", headers={"Authorization": f"Bearer {kept}"}).status_code == 401


@pytest.mark.parametrize("claims, rules, reason", [
    ({**BOB, "email": "bob@evil.com"}, {"allowed_domains": ["example.com"]}, "domain"),
    ({**BOB, "email_verified": False}, {"allowed_domains": ["example.com"]}, "domain"),
    ({**BOB, "roles": ["sales"]}, {"require_roles": ["eng", "admin"]}, "group"),
    ({**BOB, "roles": ["sales"]}, {"mode": "deny"}, "not-allowed"),
])
def test_people_the_rules_refuse_get_no_session_and_an_audit_record(cfg, dist, spec, provider, claims, rules, reason):
    with client(cfg, dist, {**spec, "roles": {}, "access": rules}) as c:
        r = sign_in(c, provider, **claims)
        assert r.status_code == 303 and r.headers["location"] == "/console/login?retry=1"
        assert c.get("/cx/v1/console/me").status_code == 401
    records = [json.loads(line) for line in Path(cfg.audit).read_text().splitlines()]
    assert any(x["op"] == "sso_denied" and x.get("error") == reason for x in records)


def test_the_allowed_domain_passes_a_verified_email(cfg, dist, spec, provider):
    with client(cfg, dist, {**spec, "access": {"allowed_domains": ["Example.com"]}}) as c:
        assert sign_in(c, provider, **BOB).headers["location"] == "/console/audit"


def test_approval_mode_holds_a_person_without_the_admin_role_until_an_admin_approves(cfg, dist, spec, provider):
    rules = {"mode": "approval"}
    carol = {"sub": "u-carol", "email": "carol@example.com", "email_verified": True, "roles": ["sales"]}
    with client(cfg, dist, {**spec, "access": rules}) as c:
        r = sign_in(c, provider, **carol)
        assert r.headers["location"] == "/console/pending?reason=pending"
        assert c.get("/cx/v1/console/me").status_code == 401
        assert sign_in(c, provider, **ALICE).headers["location"] == "/console/audit"  # the admin role needs no approval
        [uid] = [k for k, v in table(replace(cfg, sso=spec), "users").all().items() if v["sub"] == "u-carol"]
        table(replace(cfg, sso=spec), "users").update(uid, status="active")
        assert sign_in(c, provider, **carol).headers["location"] == "/console/audit"


def test_a_disabled_person_is_refused_at_the_next_sign_in(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **BOB)
        users = table(replace(cfg, sso=spec), "users")
        [uid] = users.all()
        users.update(uid, status="disabled")
        assert sign_in(c, provider, **BOB).headers["location"] == "/console/login?retry=1"


def test_only_the_admin_role_makes_an_admin(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **{**ALICE, "roles": ["platform-admins", "admins"]})  # other names are normal roles
        assert c.get("/cx/v1/console/me").json()["role"] == "member"


def test_groups_missing_from_the_id_token_are_read_from_userinfo(cfg, dist, spec, provider):
    provider.unsigned_roles = True
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **ALICE)
        assert c.get("/cx/v1/console/me").json()["admin"] is True


def test_a_replayed_code_a_bad_state_and_a_missing_login_are_refused(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        r = c.get("/console/login", follow_redirects=False)
        code, state = provider.authorize(r.headers["location"], **ALICE)
        assert c.get("/console/callback", params={"code": code, "state": "wrong"}, follow_redirects=False
                     ).headers["location"]== "/console/login?retry=1"
        assert c.get("/cx/v1/console/me").status_code == 401
    with client(cfg, dist, spec) as c:
        assert c.get("/console/callback", params={"code": "x", "state": "y"}, follow_redirects=False
                     ).headers["location"]== "/console/login?retry=1"  # no login in progress
        first = c.get("/console/login", follow_redirects=False)
        code, state = provider.authorize(first.headers["location"], **ALICE)
        assert c.get("/console/callback", params={"code": code, "state": state}, follow_redirects=False
                     ).headers["location"] == "/console/"
        again = c.get("/console/login", follow_redirects=False)  # a second login, with the first code reused
        _, state2 = provider.authorize(again.headers["location"], **ALICE)
        assert c.get("/console/callback", params={"code": code, "state": state2}, follow_redirects=False
                     ).headers["location"] == "/console/login?retry=1"


@pytest.mark.parametrize("change", [{"audience": "another-app"}, {"algorithm": "none"}])
def test_id_tokens_for_another_audience_or_without_a_signature_are_refused(cfg, dist, spec, provider, change):
    for key, value in change.items():
        setattr(provider, key, value)
    with client(cfg, dist, spec) as c:
        assert sign_in(c, provider, **ALICE).headers["location"] == "/console/login?retry=1"
        assert c.get("/cx/v1/console/me").status_code == 401


def test_the_next_page_stays_inside_the_console(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        for target in ("https://evil.example/x", "//evil.example", "/cx/v1/admin/status", "/console/../x"):
            assert sign_in(c, provider, next=target, **ALICE).headers["location"] == "/console/"


def test_the_pasted_token_sign_in_is_gone(cfg, dist, spec):
    with client(cfg, dist, spec) as c:
        assert c.post("/console/session", json={"token": "cx_x"}).status_code in (404, 405)


def test_without_sso_the_login_page_says_it_is_not_set_up(cfg, dist):
    with app_for(cfg, dist) as c:
        r = c.get("/console/login", follow_redirects=False)
        assert r.headers["location"] == "/console/unavailable?reason=not-set-up"


def test_an_unreachable_provider_says_so_instead_of_failing(cfg, dist, spec):
    with client(cfg, dist, {**spec, "issuer": "http://127.0.0.1:9"}) as c:
        r = c.get("/console/login", follow_redirects=False)
        assert r.headers["location"] == "/console/unavailable?reason=provider"


def test_a_console_link_signs_one_admin_in_once(cfg, dist, spec):
    cfg = replace(cfg, sso=spec)
    with app_for(cfg, dist) as c:
        link = sso.make_link(cfg, "operator")
        path = link.removeprefix("http://localhost:8080")
        r = c.get(path, follow_redirects=False)
        assert r.status_code == 303 and r.headers["location"] == "/console/"
        me = c.get("/cx/v1/console/me").json()
        assert me["sub"] == "operator" and me["admin"] is True
        assert c.get(path, follow_redirects=False).headers["location"] == "/console/login?retry=1"  # used once


def test_a_console_link_expires_and_works_beside_sso(cfg, dist, spec):
    cfg = replace(cfg, sso=spec)
    with app_for(cfg, dist) as c:
        old = sso.make_link(cfg, ttl=-1).removeprefix("http://localhost:8080")
        assert c.get(old, follow_redirects=False).headers["location"] == "/console/login?retry=1"
    with app_for(cfg, dist) as c:
        fresh = sso.make_link(cfg).removeprefix("http://localhost:8080")
        assert c.get(fresh, follow_redirects=False).headers["location"] == "/console/"


def test_without_sso_the_console_link_is_the_way_in(cfg, dist):
    with app_for(cfg, dist) as c:
        path = sso.make_link(cfg).removeprefix("http://localhost:8080")
        assert c.get(path, follow_redirects=False).headers["location"] == "/console/"
        assert c.get("/cx/v1/admin/status", headers=MARK).status_code == 200


def test_the_rules_decide_roles_and_status():
    spec = {"access": {"mode": "approval"}}
    assert sso.decide(spec, None, "a@x.io", True, ["admin"]) == ("active", "admin", "ok")
    assert sso.decide(spec, None, "a@x.io", True, ["eng", "role:admin"])[1] == "admin"
    assert sso.decide(spec, None, "a@x.io", True, ["other"]) == ("pending", "member", "pending")
    assert sso.decide(spec, None, "a@x.io", True, ["admins"]) == ("pending", "member", "pending")
    assert sso.decide(spec, {"status": "active", "role": "user"}, None, False, [])[0] == "active"
    assert sso.decide(spec, {"status": "disabled"}, None, False, ["admin"]) == ("denied", None, "disabled")


def test_paths_and_lists_are_read_strictly():
    assert sso.safe_next("/console/spaces/new?x=1") == "/console/spaces/new?x=1"
    assert sso.safe_next("/console") == "/console"
    assert sso.listed("a, b") == ["a", "b"] and sso.listed(None) == [] and sso.listed(["a", 1]) == ["a"]


def test_a_login_cookie_that_expired_or_was_changed_is_refused(cfg):
    value = sso.seal(cfg, {"state": "s", "exp": time.time() + 60})
    assert sso.unseal(cfg, value)["state"] == "s"
    assert sso.unseal(cfg, value[:-2] + "xx") is None
    assert sso.unseal(cfg, sso.seal(cfg, {"state": "s", "exp": time.time() - 1})) is None


def backchannel(c, token):
    return c.post("/console/backchannel-logout", data={"logout_token": token})


def test_a_back_channel_logout_ends_that_persons_sessions_only(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as alice, client(cfg, dist, spec) as phone, client(cfg, dist, spec) as bob:
        for c, who in ((alice, ALICE), (phone, ALICE), (bob, BOB)):
            sign_in(c, provider, **who)
        assert backchannel(alice, provider.logout_token("u-alice")).status_code == 200
        assert alice.get("/cx/v1/console/me").status_code == 401 and phone.get("/cx/v1/console/me").status_code == 401
        assert bob.get("/cx/v1/console/me").status_code == 200  # someone else's session is theirs
        assert backchannel(alice, provider.logout_token("u-nobody")).status_code == 200  # nothing to end is no error
    records = [json.loads(line) for line in Path(cfg.audit).read_text().splitlines()]
    assert any(r["op"] == "sso_backchannel_logout" and r["agent"] == "u-alice" for r in records)


@pytest.mark.parametrize("over", [
    {"events": {}}, {"nonce": "n"}, {"aud": "another-app"}, {"iat": 1}, {"sub": None}, {"events": None}])
def test_a_logout_token_that_is_not_one_ends_nothing(cfg, dist, spec, provider, over):
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **ALICE)
        sub = over.pop("sub", "u-alice")
        assert backchannel(c, provider.logout_token(sub, **over)).status_code == 400
        assert c.get("/cx/v1/console/me").status_code == 200


def test_a_logout_token_is_used_once_and_must_be_signed_by_the_provider(cfg, dist, spec, provider):
    other = type(provider)()
    try:
        with client(cfg, dist, spec) as c:
            sign_in(c, provider, **ALICE)
            forged = other.logout_token("u-alice", iss=provider.url, aud="console")
            assert backchannel(c, forged).status_code == 400 and c.get("/cx/v1/console/me").status_code == 200
            token = provider.logout_token("u-alice")
            assert backchannel(c, token).status_code == 200
            sign_in(c, provider, **ALICE)
            assert backchannel(c, token).status_code == 400  # replayed
            assert c.get("/cx/v1/console/me").status_code == 200
    finally:
        other.close()


def test_back_channel_logout_is_off_without_sso(cfg, dist):
    with app_for(cfg, dist) as c:
        assert backchannel(c, "x").status_code == 400


def test_an_auth0_style_provider_signs_people_in(cfg, dist, spec, provider):
    provider.slash = True  # the issuer ends with a slash
    auth0 = {**spec, "issuer": provider.issuer}
    namespaced = {"sub": "auth0|u1", "email": "alice@example.com", "email_verified": True, "name": "Alice",
                  "https://cx.example.com/roles": ["admin"]}
    with client(cfg, dist, auth0) as c:
        assert sign_in(c, provider, **namespaced).headers["location"] == "/console/audit"
        me = c.get("/cx/v1/console/me").json()
        assert me["admin"] is True and me["sub"] == "alice@example.com"
        [person] = table(replace(cfg, sso=auth0), "users").all().values()
        assert person["roles"] == ["admin"] and person["sub"] == "auth0|u1"


def test_roles_are_found_in_the_roles_claim_or_a_namespaced_one():
    assert sso.roles_of({"https://x.example/roles": ["a"]}) == ["a"]
    assert sso.roles_of({"roles": ["b"], "https://x.example/roles": ["a"]}) == ["b"]
    assert sso.roles_of({"a": 1}) is None


def test_the_link_command_prints_a_single_use_url_and_the_old_name_is_gone(tmp_path, monkeypatch):
    from typer.testing import CliRunner

    from contextgw.main import app

    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    monkeypatch.setenv("GATEWAY_VALUES", "storage:\n  dsn: memory://link\n")
    done = CliRunner().invoke(app, ["link", "--name", "ops"])
    assert done.exit_code == 0 and done.output.strip().startswith("http://localhost:8080/console/link?token=")
    assert CliRunner().invoke(app, ["console-link"]).exit_code != 0


def test_a_person_sent_back_to_sign_in_is_asked_who_they_are(cfg, dist, spec, provider):
    def asked(path):
        where = c.get(path, follow_redirects=False).headers["location"]
        return urllib.parse.parse_qs(urllib.parse.urlsplit(where).query)

    with client(cfg, dist, spec) as c:
        assert asked("/console/login?retry=1")["prompt"] == ["login"]
        assert "prompt" not in asked("/console/login")


TENANTS = {"enabled": True, "plan": {"id": "free", "limits": {"spaces": 1}}}
CAROL = {"sub": "u-carol", "email": "carol@example.com", "email_verified": True, "name": "Carol Shaw",
         "roles": ["staff"]}
DAN = {"sub": "u-dan", "email": "dan@example.com", "email_verified": True, "name": "Dan", "roles": ["staff"]}
SPACE = {"name": "Notes", "read": ["user:carol@example.com"]}  # a customer names its own people


def session_principal(c, cfg):
    from contextgw.guardrails import identity
    return identity.authenticate(f"Bearer {c.cookies.get('contextgw_console')}", cfg)


def onboard(c, name: str) -> str:
    """Step one of onboarding: the person names their first organization and the session moves into it."""
    made = c.post("/cx/v1/console/onboarding", headers=MARK, json={"name": name, "done": True})
    assert made.status_code == 200, made.text
    return made.json()["org_id"]


def test_a_first_sign_in_makes_a_hidden_root_and_no_organization(cfg, dist, spec, provider):
    tenant_spec = {**spec, "tenants": TENANTS}
    with client(cfg, dist, tenant_spec) as c:
        assert sign_in(c, provider, **CAROL).headers["location"] == "/console/audit"
        me = c.get("/cx/v1/console/me").json()
        assert me["org"] is None and me["memberships"] == [] and me["home"] is None and me["admin"] is False
        assert me["tenant"] == {"owner": True, "onboarded": False, "limit_orgs": 3, "orgs": 0, "needs_org": True}
        p = session_principal(c, replace(cfg, sso=tenant_spec))
        assert p.org.startswith("u-") and len(p.org) == 14 and p.role == "member"  # inert until onboarding
        assert c.post("/cx/v1/search", headers=MARK, json={"query": "x"}).status_code == 403
        for path in ("orgs", "users", "modules", "traces", "models"):
            assert c.get(f"/cx/v1/admin/console/{path}", headers=MARK).status_code == 403, path
        assert p.org not in c.get("/cx/v1/console/me").text  # the root's id is never shown
    people = table(replace(cfg, sso=tenant_spec), "users").all()
    [carol] = [u for u in people.values() if u["sub"] == "u-carol"]
    assert carol["org"] == carol["home"] == p.org and carol["tenant_owner"] is True and carol["role"] == "member"


def test_onboarding_creates_the_first_organization_and_binds_the_session_to_it(cfg, dist, spec, provider):
    tenant_spec = {**spec, "tenants": TENANTS}
    with client(cfg, dist, tenant_spec) as c:
        sign_in(c, provider, **CAROL)
        root = session_principal(c, replace(cfg, sso=tenant_spec)).org
        assert c.post("/cx/v1/console/onboarding", json={"name": "x"}).status_code == 403  # the console's header
        assert c.post("/cx/v1/console/onboarding", headers=MARK, json={"name": "x" * 81}).status_code == 400
        made = onboard(c, "Carol Labs")
        assert made == "carol-labs"
        p = session_principal(c, replace(cfg, sso=tenant_spec))
        assert p.org == made and p.role == "admin"
        me = c.get("/cx/v1/console/me").json()
        assert me["org"] == made and me["home"] == made and me["admin"] is True
        assert [(m["org_id"], m["relation"], m["role"]) for m in me["memberships"]] == [(made, "owner", "admin")]
        assert me["tenant"] == {"owner": True, "onboarded": True, "limit_orgs": 3, "orgs": 1, "needs_org": False}
        listed = c.get("/cx/v1/admin/console/orgs", headers=MARK).json()
        assert [o["org_id"] for o in listed["tree"]] == [made] and listed["limit"] == {"orgs": 3, "used": 1}
        assert listed["tree"][0]["plan"]["name"] == "Basic" and listed["tree"][0]["parent"] == root
        renamed = c.post("/cx/v1/console/onboarding", headers=MARK, json={"name": "Carol Works"}).json()
        assert renamed["org_id"] == made and renamed["orgs"] == 1  # a second time renames, never makes another
        c.post("/cx/v1/console/logout", headers=MARK)
        sign_in(c, provider, **CAROL)
        assert c.get("/cx/v1/console/me").json()["org"] == made  # the next sign-in lands in it


def test_a_person_with_a_provider_role_gets_no_tenant(cfg, dist, spec, provider):
    with client(cfg, dist, {**spec, "tenants": TENANTS}) as c:
        sign_in(c, provider, **ALICE)
        me = c.get("/cx/v1/console/me").json()
        assert me["org"] is None and me["tenant"] is None and me["admin"] is True


def test_with_tenants_off_nobody_gets_an_organization(cfg, dist, spec, provider):
    with client(cfg, dist, {**spec, "access": {"mode": "approval"}}) as c:
        assert sign_in(c, provider, **CAROL).headers["location"] == "/console/pending?reason=pending"
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **DAN)
        me = c.get("/cx/v1/console/me").json()
        assert me["org"] is None and me["tenant"] is None and me["role"] == "member"
    assert not [o for o in cfg.orgs if o.startswith("u-")]


def invite_dan(c, provider, role="developer"):
    """Carol signs in, makes her first organization and carol-team beside it, invites Dan to it; returns her first."""
    sign_in(c, provider, **CAROL)
    first = onboard(c, "Carol Home")
    assert c.put("/cx/v1/admin/console/orgs", headers=MARK, json={"org_id": "carol-team", "name": "Team"}).json()
    made = c.post("/cx/v1/admin/console/invites", headers=MARK,
                  json={"email": "DAN@example.com", "org_id": "carol-team", "role": role})
    assert made.status_code == 201, made.text
    c.post("/cx/v1/console/logout", headers=MARK)
    return first


def test_an_invited_person_joins_once_they_accept_and_works_there(cfg, dist, spec, provider):
    tenant_spec = {**spec, "tenants": TENANTS}
    with client(cfg, dist, tenant_spec) as c:
        invite_dan(c, provider)
        sign_in(c, provider, **DAN)
        me = c.get("/cx/v1/console/me").json()
        assert me["org"] is None and me["tenant"]["needs_org"] is True and me["invitations"] == 1
        assert me["memberships"] == []
        [waiting] = c.get("/cx/v1/console/invitations").json()["invitations"]
        assert waiting["org_id"] == "carol-team" and waiting["tenant_name"] is None and waiting["role"] == "developer"
        assert c.post("/cx/v1/console/invitations/accept", json={"org_id": "carol-team"}).status_code == 403
        joined = c.post("/cx/v1/console/invitations/accept", headers=MARK, json={"org_id": "carol-team"})
        assert joined.status_code == 200 and joined.json()["role"] == "developer"
        again = c.post("/cx/v1/console/invitations/accept", headers=MARK, json={"org_id": "carol-team"})
        assert again.json() == joined.json()  # accepting twice is the same membership
        me = c.get("/cx/v1/console/me").json()  # the session leaves the hidden root for the organization joined
        assert me["org"] == "carol-team" and me["tenant"]["needs_org"] is False and me["home"] is None
        assert [(m["org_id"], m["relation"]) for m in me["memberships"]] == [("carol-team", "member")]
        assert me["invitations"] == 0 and me["billing_url"] is None  # no control plane, so no billing yet
    assert not table(replace(cfg, sso=tenant_spec), "invites").all()


def test_switching_into_a_membership_reissues_the_session_and_nowhere_else(cfg, dist, spec, provider):
    tenant_spec = {**spec, "tenants": TENANTS}
    with client(cfg, dist, tenant_spec) as c:
        carols = invite_dan(c, provider)
        sign_in(c, provider, **DAN)
        home = onboard(c, "Dan Labs")
        c.post("/cx/v1/console/invitations/accept", headers=MARK, json={"org_id": "carol-team"})
        old = c.cookies.get("contextgw_console")
        refused = c.post("/cx/v1/console/switch", headers=MARK, json={"org_id": carols})  # Carol's own, not his
        assert refused.status_code == 403 and c.cookies.get("contextgw_console") == old
        assert c.post("/cx/v1/console/switch", json={"org_id": "carol-team"}).status_code == 403  # the header
        moved = c.post("/cx/v1/console/switch", headers=MARK, json={"org_id": "carol-team"})
        assert moved.json() == {"org_id": "carol-team", "role": "developer"}
        p = session_principal(c, replace(cfg, sso=tenant_spec))
        assert p.org == "carol-team" and p.role == "developer"
        assert c.get("/cx/v1/admin/status", headers={"Authorization": f"Bearer {old}"}).status_code == 401
        assert c.get("/cx/v1/console/me").json()["org"] == "carol-team"
        c.post("/cx/v1/console/logout", headers=MARK)
        sign_in(c, provider, **DAN)
        assert c.get("/cx/v1/console/me").json()["org"] == "carol-team"  # the next sign-in lands where he was
        root = table(replace(cfg, sso=tenant_spec), "users").get(c.get("/cx/v1/console/me").json()["uid"])["home"]
        assert c.post("/cx/v1/console/switch", headers=MARK, json={"org_id": root}).status_code == 403  # hidden
        back = c.post("/cx/v1/console/switch", headers=MARK, json={"org_id": home})
        assert back.json() == {"org_id": home, "role": "admin"}


def test_a_removed_member_falls_back_to_their_own_organization_or_to_onboarding(cfg, dist, spec, provider):
    tenant_spec = {**spec, "tenants": TENANTS}
    with client(cfg, dist, tenant_spec) as c:
        invite_dan(c, provider)
        sign_in(c, provider, **DAN)
        c.post("/cx/v1/console/invitations/accept", headers=MARK, json={"org_id": "carol-team"})
        assert c.get("/cx/v1/console/me").json()["org"] == "carol-team"
        dan_session = c.cookies.get("contextgw_console")
        c.cookies.clear()
        sign_in(c, provider, **CAROL)
        listed = c.get("/cx/v1/admin/console/orgs/carol-team/members", headers=MARK).json()["members"]
        assert [(m["email"], m["relation"]) for m in listed] == [("carol@example.com", "owner"),
                                                                ("dan@example.com", "member")]
        owner = listed[0]["uid"]
        assert c.put(f"/cx/v1/admin/console/orgs/carol-team/members/{owner}", headers=MARK,
                     json={"role": "member"}).status_code == 400  # the owner's role never changes
        gone = c.delete(f"/cx/v1/admin/console/orgs/carol-team/members/{listed[1]['uid']}", headers=MARK)
        assert gone.status_code == 200
        c.cookies.clear()
        assert c.get("/cx/v1/admin/status", headers={"Authorization": f"Bearer {dan_session}"}).status_code == 401
        sign_in(c, provider, **DAN)
        me = c.get("/cx/v1/console/me").json()
        assert me["org"] is None and me["memberships"] == [] and me["tenant"]["needs_org"] is True  # onboarding
        home = onboard(c, "Dan Labs")
        assert c.get("/cx/v1/console/me").json()["org"] == home


def test_a_session_left_in_the_hidden_root_moves_to_the_first_organization(cfg, dist, spec, provider):
    tenant_spec = {**spec, "tenants": TENANTS}
    users = table(replace(cfg, sso=tenant_spec), "users")
    with client(cfg, dist, tenant_spec) as c:
        sign_in(c, provider, **CAROL)
        root = session_principal(c, replace(cfg, sso=tenant_spec)).org
        first = onboard(c, "Carol Home")
        [uid] = users.all()
        users.update(uid, org=root)  # as a session made before roots were hidden left it
        c.post("/cx/v1/console/logout", headers=MARK)
        sign_in(c, provider, **CAROL)
        assert session_principal(c, replace(cfg, sso=tenant_spec)).org == first
        assert c.get("/cx/v1/console/me").json()["org"] == first


def test_deleting_the_last_organization_returns_to_onboarding(cfg, dist, spec, provider):
    tenant_spec = {**spec, "tenants": TENANTS}
    with client(cfg, dist, tenant_spec) as c:
        sign_in(c, provider, **CAROL)
        first = onboard(c, "Carol Home")
        assert c.delete(f"/cx/v1/admin/console/orgs/{first}", headers=MARK).status_code == 200
        me = c.get("/cx/v1/console/me").json()
        assert me["org"] is None and me["memberships"] == [] and me["tenant"]["needs_org"] is True
        assert session_principal(c, replace(cfg, sso=tenant_spec)).role == "member"
        assert onboard(c, "Carol Again") == "carol-again"


def test_the_fourth_organization_is_refused(cfg, dist, spec, provider):
    with client(cfg, dist, {**spec, "tenants": TENANTS}) as c:
        sign_in(c, provider, **CAROL)
        onboard(c, "Carol Home")
        for n in (2, 3):
            made = c.put("/cx/v1/admin/console/orgs", headers=MARK, json={"org_id": f"carol-{n}", "name": f"T{n}"})
            assert made.status_code == 200, made.text
        over = c.put("/cx/v1/admin/console/orgs", headers=MARK, json={"org_id": "carol-4", "name": "Four"})
        assert over.status_code == 429 and over.json()["code"] == "quota_exceeded"
        assert over.json()["detail"] == "You can create up to 3 organizations."
        listed = c.get("/cx/v1/admin/console/orgs", headers=MARK).json()
        assert listed["limit"] == {"orgs": 3, "used": 3} and len(listed["tree"]) == 3
        assert {m["org_id"] for m in c.get("/cx/v1/console/me").json()["memberships"]} == {
            "carol-home", "carol-2", "carol-3"}


def test_an_unverified_email_cannot_accept_an_invite(cfg, dist, spec, provider):
    tenant_spec = {**spec, "tenants": TENANTS}
    with client(cfg, dist, tenant_spec) as c:
        invite_dan(c, provider)
        sign_in(c, provider, **{**DAN, "email_verified": False})
        assert c.get("/cx/v1/console/invitations").json()["invitations"] == []
        out = c.post("/cx/v1/console/invitations/accept", headers=MARK, json={"org_id": "carol-team"})
        assert out.status_code == 403


def test_terms_are_recorded_once_at_the_first_sign_in(cfg, dist, spec, provider):
    tenant_spec = {**spec, "tenants": TENANTS}
    users = table(replace(cfg, sso=tenant_spec), "users")
    with client(cfg, dist, tenant_spec) as c:
        sign_in(c, provider, **CAROL)
        [first] = [u["terms_accepted_at"] for u in users.all().values()]
        [uid] = users.all()
        users.update(uid, terms_accepted_at=1)
        c.post("/cx/v1/console/logout", headers=MARK)
        sign_in(c, provider, **CAROL)
        assert first and users.get(uid)["terms_accepted_at"] == 1


def test_the_name_comes_from_given_and_family_names_when_name_is_empty(cfg, dist, spec, provider):
    with client(cfg, dist, {**spec, "tenants": TENANTS}) as c:
        sign_in(c, provider, **{**DAN, "name": "", "given_name": "Dan", "family_name": "Abramov"})
        me = c.get("/cx/v1/console/me").json()
        assert me["name"] == "Dan Abramov" and "name" not in me["tenant"]  # the account itself has no name


def test_the_public_config_names_the_identity_provider(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        out = c.get("/cx/v1/console/config").json()
    assert out == {"sso": True, "identity_url": provider.url.rstrip("/"), "console_app_id": "console"}


def test_a_tenant_admin_works_inside_its_own_organizations_and_never_another_tenants(cfg, dist, spec, provider):
    with client(cfg, dist, {**spec, "tenants": TENANTS}) as c:
        sign_in(c, provider, **DAN)
        other = onboard(c, "Dan Labs")
        c.post("/cx/v1/console/logout", headers=MARK)
        sign_in(c, provider, **CAROL)
        first = onboard(c, "Carol Home")
        child = c.put("/cx/v1/admin/console/orgs", headers=MARK, json={"org_id": "carol-team", "name": "Team"})
        assert child.status_code == 200 and child.json()["created"]
        made = c.post("/cx/v1/admin/console/spaces", headers=MARK, json={**SPACE, "space_id": "home"})
        assert made.status_code == 201
        moved = c.post("/cx/v1/console/switch", headers=MARK, json={"org_id": "carol-team"})
        assert moved.status_code == 200 and moved.json()["role"] == "admin"
        inside = c.post("/cx/v1/admin/console/spaces", headers=MARK, json={**SPACE, "space_id": "team-notes"})
        assert inside.status_code == 201, inside.text
        listed = c.get("/cx/v1/admin/console/orgs", headers=MARK).json()
        assert listed["current"] == "carol-team" and {o["org_id"] for o in listed["tree"]} == {first, "carol-team"}
        for header in (other, "root", "nowhere"):
            out = c.get("/cx/v1/admin/console/orgs", headers={**MARK, "X-CX-Org": header}).json()
            assert out["current"] == "carol-team" and other not in {o["org_id"] for o in out["tree"]}
        ignored = c.post("/cx/v1/admin/console/spaces", headers={**MARK, "X-CX-Org": other},
                         json={**SPACE, "space_id": "sneaky"})
        assert ignored.status_code == 201
        assert c.delete(f"/cx/v1/admin/console/orgs/{other}", headers=MARK).status_code == 404
        counts = {o["org_id"]: o["spaces"] for o in c.get("/cx/v1/admin/console/orgs", headers=MARK).json()["tree"]}
        assert counts == {first: 1, "carol-team": 2}  # the ignored header left the space where she works
        c.post("/cx/v1/console/logout", headers=MARK)
        sign_in(c, provider, **DAN)
        theirs = c.get("/cx/v1/admin/console/orgs", headers=MARK).json()["tree"]
        assert [(o["org_id"], o["spaces"]) for o in theirs] == [(other, 0)]


def test_me_has_billing_url_for_the_owner_once_a_control_plane_connects(cfg, dist, spec, provider):
    from contextgw.tenancy.service import Tenancy
    tenant_spec = {**spec, "tenants": TENANTS}
    Tenancy(replace(cfg, sso=tenant_spec)).connect("plane", "https://control.example.com/", "main")
    with client(cfg, dist, tenant_spec) as c:
        first = invite_dan(c, provider)
        sign_in(c, provider, **CAROL)
        me = c.get("/cx/v1/console/me").json()
        assert me["org"] == first and me["billing_url"] == f"https://control.example.com/account?org=main%3A{first}"
        c.post("/cx/v1/console/logout", headers=MARK)
        sign_in(c, provider, **DAN)
        c.post("/cx/v1/console/invitations/accept", headers=MARK, json={"org_id": "carol-team"})
        member = c.get("/cx/v1/console/me").json()
        assert member["org"] == "carol-team" and member["billing_url"] is None  # a member never manages billing


def test_a_member_leaves_on_their_own_and_cannot_remove_others(cfg, dist, spec, provider):
    with client(cfg, dist, {**spec, "tenants": TENANTS}) as c:
        invite_dan(c, provider, role="member")
        sign_in(c, provider, **DAN)
        home = onboard(c, "Dan Labs")
        c.post("/cx/v1/console/invitations/accept", headers=MARK, json={"org_id": "carol-team"})
        me = c.get("/cx/v1/console/me").json()
        assert me["org"] == home  # joining keeps him where he works
        detail = c.get("/cx/v1/admin/console/orgs/carol-team", headers=MARK)
        assert detail.status_code == 404  # his own organization's admin, not this one's
        left = c.delete(f"/cx/v1/admin/console/orgs/carol-team/members/{me['uid']}", headers=MARK)
        assert left.status_code == 200 and left.json()["removed"] is True
        assert [m["org_id"] for m in c.get("/cx/v1/console/me").json()["memberships"]] == [home]
        mine = c.get(f"/cx/v1/admin/console/orgs/{home}", headers=MARK).json()
        assert mine["main"] is False and mine["tenant"] is None and mine["plan"]["id"] == "free"
        assert mine["billing"] == {"status": "none"}
