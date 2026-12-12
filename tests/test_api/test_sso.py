# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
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
ADMINS = {"group:platform": "admin", "group:eng": "user"}


def client(cfg, dist, spec):
    return app_for(replace(cfg, sso=spec), dist)


def sign_in(c, provider, next="/console/audit", **claims):
    r = c.get("/console/login", params={"next": next}, follow_redirects=False)
    assert r.status_code == 303, r.text
    code, state = provider.authorize(r.headers["location"], **claims)
    return c.get("/console/callback", params={"code": code, "state": state}, follow_redirects=False)


ALICE = {"sub": "u-alice", "email": "alice@example.com", "email_verified": True, "name": "Alice",
         "roles": ["platform"]}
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
        assert me["admin"] is False and me["role"] == "user" and "group:eng" in me["groups"]
        assert c.get("/cx/v1/admin/status", headers=MARK).status_code == 403


def test_a_session_ends_when_it_is_signed_out_and_the_provider_is_told(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **ALICE)
        assert c.post("/cx/v1/console/logout").status_code == 403  # the console's header is required
        out = c.post("/cx/v1/console/logout", headers=MARK).json()
        assert out["redirect"].startswith(f"{provider.url}/logout?") and "client_id=console" in out["redirect"]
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
    ({**BOB, "roles": ["sales"]}, {"require_roles": ["eng", "platform"]}, "group"),
    ({**BOB, "roles": ["sales"]}, {"mode": "deny"}, "not-allowed"),
])
def test_people_the_rules_refuse_get_no_session_and_an_audit_record(cfg, dist, spec, provider, claims, rules, reason):
    with client(cfg, dist, {**spec, "roles": {}, "access": rules}) as c:
        r = sign_in(c, provider, **claims)
        assert r.status_code == 303 and r.headers["location"] == f"/console/denied?reason={reason}"
        assert c.get("/cx/v1/console/me").status_code == 401
    records = [json.loads(line) for line in Path(cfg.audit).read_text().splitlines()]
    assert any(x["op"] == "sso_denied" and x.get("error") == reason for x in records)


def test_the_allowed_domain_passes_a_verified_email(cfg, dist, spec, provider):
    with client(cfg, dist, {**spec, "access": {"allowed_domains": ["Example.com"]}}) as c:
        assert sign_in(c, provider, **BOB).headers["location"] == "/console/audit"


def test_approval_mode_holds_an_unmapped_person_until_an_admin_approves(cfg, dist, spec, provider):
    rules = {"mode": "approval"}
    carol = {"sub": "u-carol", "email": "carol@example.com", "email_verified": True, "roles": ["sales"]}
    with client(cfg, dist, {**spec, "access": rules}) as c:
        r = sign_in(c, provider, **carol)
        assert r.headers["location"] == "/console/pending?reason=pending"
        assert c.get("/cx/v1/console/me").status_code == 401
        assert sign_in(c, provider, **BOB).headers["location"] == "/console/audit"  # a mapped role needs no approval
        [uid] = [k for k, v in table(replace(cfg, sso=spec), "users").all().items() if v["sub"] == "u-carol"]
        table(replace(cfg, sso=spec), "users").update(uid, status="active")
        assert sign_in(c, provider, **carol).headers["location"] == "/console/audit"


def test_a_disabled_person_is_refused_at_the_next_sign_in(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **BOB)
        users = table(replace(cfg, sso=spec), "users")
        [uid] = users.all()
        users.update(uid, status="disabled")
        assert sign_in(c, provider, **BOB).headers["location"] == "/console/denied?reason=disabled"


def test_bootstrap_admins_are_admins_before_any_role_mapping(cfg, dist, spec, provider):
    with client(cfg, dist, {**spec, "roles": {}, "admins": ["alice@example.com"]}) as c:
        sign_in(c, provider, **ALICE)
        assert c.get("/cx/v1/console/me").json()["admin"] is True
    with client(cfg, dist, {**spec, "roles": {}, "admins": ["alice@example.com"]}) as c:
        sign_in(c, provider, **{**ALICE, "email_verified": False})  # an unverified email is not enough
        assert c.get("/cx/v1/console/me").json()["admin"] is False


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
                     ).headers["location"].startswith("/console/denied")
        assert c.get("/cx/v1/console/me").status_code == 401
    with client(cfg, dist, spec) as c:
        assert c.get("/console/callback", params={"code": "x", "state": "y"}, follow_redirects=False
                     ).headers["location"].startswith("/console/denied")  # no login in progress
        first = c.get("/console/login", follow_redirects=False)
        code, state = provider.authorize(first.headers["location"], **ALICE)
        assert c.get("/console/callback", params={"code": code, "state": state}, follow_redirects=False
                     ).headers["location"] == "/console/"
        again = c.get("/console/login", follow_redirects=False)  # a second login, with the first code reused
        _, state2 = provider.authorize(again.headers["location"], **ALICE)
        assert c.get("/console/callback", params={"code": code, "state": state2}, follow_redirects=False
                     ).headers["location"] == "/console/denied?reason=token"


@pytest.mark.parametrize("change", [{"audience": "another-app"}, {"algorithm": "none"}])
def test_id_tokens_for_another_audience_or_without_a_signature_are_refused(cfg, dist, spec, provider, change):
    for key, value in change.items():
        setattr(provider, key, value)
    with client(cfg, dist, spec) as c:
        assert sign_in(c, provider, **ALICE).headers["location"] == "/console/denied?reason=token"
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
        assert c.get(path, follow_redirects=False).headers["location"] == "/console/denied?reason=link"  # used once


def test_a_console_link_expires_and_can_be_switched_off(cfg, dist, spec):
    cfg = replace(cfg, sso=spec)
    with app_for(cfg, dist) as c:
        old = sso.make_link(cfg, ttl=-1).removeprefix("http://localhost:8080")
        assert c.get(old, follow_redirects=False).headers["location"] == "/console/denied?reason=link"
    off = replace(cfg, sso={**spec, "console_link": False})
    with app_for(off, dist) as c:
        fresh = sso.make_link(off).removeprefix("http://localhost:8080")
        assert c.get(fresh, follow_redirects=False).headers["location"] == "/console/unavailable?reason=link-off"


def test_without_sso_the_console_link_is_the_way_in(cfg, dist):
    with app_for(cfg, dist) as c:
        path = sso.make_link(cfg).removeprefix("http://localhost:8080")
        assert c.get(path, follow_redirects=False).headers["location"] == "/console/"
        assert c.get("/cx/v1/admin/status", headers=MARK).status_code == 200


def test_the_rules_decide_roles_and_status():
    spec = {"roles": {"platform": "admin", "group:eng": "user"}, "admins": ["root"],
            "access": {"mode": "approval", "default_role": "user"}}
    assert sso.decide(spec, None, "s", "a@x.io", True, ["platform"]) == ("active", "admin", "ok")
    assert sso.decide(spec, None, "s", "a@x.io", True, ["eng", "platform"])[1] == "admin"  # the highest role
    assert sso.decide(spec, None, "s", "a@x.io", True, ["other"]) == ("pending", "user", "pending")
    assert sso.decide(spec, None, "root", None, False, [])[:2] == ("active", "admin")
    assert sso.decide(spec, {"status": "active", "role": "user"}, "s", None, False, [])[0] == "active"
    assert sso.decide(spec, {"status": "disabled"}, "s", None, False, ["platform"]) == ("denied", None, "disabled")
    assert sso.decide(spec, {"role_override": "user"}, "s", None, False, ["platform"])[1] == "user"


def test_durations_and_paths_are_read_strictly():
    assert [sso.seconds(v, 1) for v in (8, "8h", "30m", "1d", "45s", "soon", None)] == [
        28800, 28800, 1800, 86400, 45, 1, 1]
    assert sso.safe_next("/console/spaces/new?x=1") == "/console/spaces/new?x=1"
    assert sso.safe_next("/console") == "/console"
    assert sso.claim({"realm_access": {"roles": ["a"]}}, "realm_access.roles") == ["a"]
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
    auth0 = {**spec, "issuer": provider.issuer, "claims": {"roles": "https://cx.example.com/roles"}}  # a URL, with dots
    namespaced = {"sub": "auth0|u1", "email": "alice@example.com", "email_verified": True, "name": "Alice",
                  "https://cx.example.com/roles": ["platform"]}
    with client(cfg, dist, auth0) as c:
        assert sign_in(c, provider, **namespaced).headers["location"] == "/console/audit"
        me = c.get("/cx/v1/console/me").json()
        assert me["admin"] is True and me["sub"] == "alice@example.com"
        [person] = table(replace(cfg, sso=auth0), "users").all().values()
        assert person["roles"] == ["platform"] and person["sub"] == "auth0|u1"


def test_a_claim_is_found_by_its_exact_name_before_a_dotted_path():
    assert sso.claim({"https://x.example/roles": ["a"]}, "https://x.example/roles") == ["a"]
    assert sso.claim({"realm_access": {"roles": ["b"]}}, "realm_access.roles") == ["b"]
    assert sso.claim({"a": 1}, "a.b") is None
