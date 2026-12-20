# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The gateway as an OAuth authorization server: registration, PKCE, consent, tokens, refresh rotation, revocation."""
import base64
import hashlib
import json
import time
import urllib.parse
from dataclasses import replace
from pathlib import Path

import pytest

from contextgw.providers.users import table

from . import test_console
from .test_sso import ALICE, BOB, MARK, client, sign_in

dist = test_console.dist
REDIRECT = "http://127.0.0.1:33418/callback"
ENGINEER = {**BOB, "roles": ["engineering"]}
VERIFIER = "v" * 64
CHALLENGE = base64.urlsafe_b64encode(hashlib.sha256(VERIFIER.encode()).digest()).rstrip(b"=").decode()


def register(c, uris=(REDIRECT,), **more):
    return c.post("/oauth/register", json={"client_name": "Claude Desktop", "redirect_uris": list(uris), **more})


def authorize_query(app, **more):
    return urllib.parse.urlencode({"response_type": "code", "client_id": app, "redirect_uri": REDIRECT,
                                   "scope": "cx:search cx:read", "state": "st8", "code_challenge": CHALLENGE,
                                   "code_challenge_method": "S256", **more})


def consent(c, query, decision="allow"):
    """The person at the consent screen: the authorize request, then their answer."""
    r = c.get(f"/cx/v1/oauth/authorize?{query}", follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"].startswith("/console/authorize?request="), r.headers
    token = urllib.parse.parse_qs(urllib.parse.urlsplit(r.headers["location"]).query)["request"][0]
    return token, c.post("/cx/v1/console/authorize", json={"request": token, "decision": decision}, headers=MARK)


def code_of(answer) -> str:
    return urllib.parse.parse_qs(urllib.parse.urlsplit(answer.json()["redirect"]).query)["code"][0]


def exchange(c, client_id, code, **more):
    return c.post("/oauth/token", data={"grant_type": "authorization_code", "client_id": client_id, "code": code,
                                        "redirect_uri": REDIRECT, "code_verifier": VERIFIER, **more})


def get_tokens(c, client_id):
    _, answer = consent(c, authorize_query(client_id))
    return exchange(c, client_id, code_of(answer)).json()


def search(c, access):
    header = {"Authorization": f"Bearer {access}"}
    return c.post("/cx/v1/search", json={"query": "deploy canary rollback"}, headers=header)


def test_the_metadata_names_the_endpoints_and_the_gateway_as_the_authorization_server(cfg, dist, spec):
    with client(cfg, dist, spec) as c:
        meta = c.get("/.well-known/oauth-authorization-server")
        root = str(c.base_url).rstrip("/")
        assert meta.json()["issuer"] == root
        assert meta.json()["authorization_endpoint"] == f"{root}/cx/v1/oauth/authorize"
        assert meta.json()["code_challenge_methods_supported"] == ["S256"]
        assert meta.headers["access-control-allow-origin"] == "*"
        assert c.options("/oauth/token").status_code == 204
        resource = c.get("/.well-known/oauth-protected-resource/mcp").json()
        assert resource["authorization_servers"] == [root]


def test_apps_register_with_safe_redirects_and_as_public_clients_only(cfg, dist, spec):
    with client(cfg, dist, spec) as c:
        made = register(c)
        assert made.status_code == 201 and made.json()["client_id"].startswith("client_")
        assert made.json()["token_endpoint_auth_method"] == "none"
        for bad in (["http://example.com/cb"], ["https://example.com/cb#frag"], ["javascript:alert(1)"], [],
                    ["https://a.example/cb"] * 6, ["https://user:pw@example.com/cb"]):
            assert register(c, bad).status_code == 400, bad
        assert register(c, token_endpoint_auth_method="client_secret_basic").status_code == 400
        assert register(c, ["https://app.example/cb", "http://localhost:8080/cb"]).status_code == 201


def test_a_person_signs_in_agrees_and_the_app_gets_tokens_that_are_the_person(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **ENGINEER)
        client_id = register(c).json()["client_id"]
        tokens = get_tokens(c, client_id)
        assert tokens["token_type"] == "Bearer" and tokens["scope"] == "cx:search cx:read" and tokens["refresh_token"]
        found = search(c, tokens["access_token"])
        assert found.status_code == 200
        assert {r["space_id"] for r in found.json()["results"]} <= {"engineering", "company"}
        listed = c.get("/cx/v1/admin/console/tokens", headers=MARK)
        assert listed.status_code == 403  # a person's app token is not an admin's


def test_the_app_is_sent_to_sign_in_first_and_comes_back_to_authorize(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        client_id = register(c).json()["client_id"]
        query = authorize_query(client_id)
        r = c.get(f"/cx/v1/oauth/authorize?{query}", follow_redirects=False)
        assert r.headers["location"].startswith("/console/login?next=")
        back = urllib.parse.unquote(r.headers["location"].split("next=", 1)[1])
        assert back == f"/cx/v1/oauth/authorize?{query}"
        done = sign_in(c, provider, next=back, **ALICE)
        assert done.headers["location"] == back


@pytest.mark.parametrize("change, expected", [
    ({"redirect_uri": "https://evil.example/cb"}, "/console/denied?reason=oauth-client"),
    ({"client_id": "client_unknown1234567"}, "/console/denied?reason=oauth-client"),
])
def test_an_unregistered_redirect_or_client_is_never_redirected_to(cfg, dist, spec, provider, change, expected):
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **ALICE)
        client_id = register(c).json()["client_id"]
        r = c.get(f"/cx/v1/oauth/authorize?{authorize_query(client_id, **change)}", follow_redirects=False)
        assert r.headers["location"] == expected


@pytest.mark.parametrize("change, error", [
    ({"code_challenge_method": "plain"}, "invalid_request"), ({"code_challenge": "short"}, "invalid_request"),
    ({"scope": "cx:admin"}, "invalid_scope"), ({"response_type": "token"}, "unsupported_response_type"),
])
def test_a_request_without_pkce_or_with_a_wrong_scope_goes_back_to_the_app_with_an_error(cfg, dist, spec, provider,
                                                                                       change, error):
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **ALICE)
        client_id = register(c).json()["client_id"]
        r = c.get(f"/cx/v1/oauth/authorize?{authorize_query(client_id, **change)}", follow_redirects=False)
        sent = urllib.parse.parse_qs(urllib.parse.urlsplit(r.headers["location"]).query)
        assert r.headers["location"].startswith(REDIRECT) and sent["error"] == [error] and sent["state"] == ["st8"]


def test_a_loopback_app_may_use_another_port(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **ALICE)
        client_id = register(c).json()["client_id"]
        other = REDIRECT.replace("33418", "40000")
        r = c.get(f"/cx/v1/oauth/authorize?{authorize_query(client_id, redirect_uri=other)}", follow_redirects=False)
        assert r.headers["location"].startswith("/console/authorize?request=")


def test_denying_sends_the_app_access_denied_and_the_consent_belongs_to_one_person(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c, client(cfg, dist, spec) as other:
        sign_in(c, provider, **ENGINEER)
        sign_in(other, provider, **ALICE)
        client_id = register(c).json()["client_id"]
        token, denied = consent(c, authorize_query(client_id), "deny")
        assert "error=access_denied" in denied.json()["redirect"] and "state=st8" in denied.json()["redirect"]
        stolen = other.post("/cx/v1/console/authorize", json={"request": token, "decision": "allow"}, headers=MARK)
        assert stolen.status_code == 400  # a request is bound to the person who made it
        assert c.post("/cx/v1/console/authorize", json={"request": token, "decision": "allow"}).status_code == 403
        details = c.get(f"/cx/v1/console/authorize?request={urllib.parse.quote(token)}").json()
        assert details["client_name"] == "Claude Desktop" and details["redirect_host"] == "127.0.0.1:33418"
        assert details["scopes"] == ["cx:search", "cx:read"]


def test_a_code_works_once_for_its_client_verifier_and_redirect(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **ALICE)
        first, second = (register(c).json()["client_id"] for _ in range(2))
        _, answer = consent(c, authorize_query(first))
        code = code_of(answer)
        assert exchange(c, first, code, code_verifier="x" * 64).json()["error"] == "invalid_grant"  # the code is spent
        _, answer = consent(c, authorize_query(first))
        assert exchange(c, second, code_of(answer)).json()["error"] == "invalid_grant"  # another client's
        _, answer = consent(c, authorize_query(first))
        wrong = exchange(c, first, code_of(answer), redirect_uri="http://127.0.0.1:1/x")
        assert wrong.json()["error"] == "invalid_grant"
        _, answer = consent(c, authorize_query(first))
        good = code_of(answer)
        assert exchange(c, first, good).status_code == 200
        assert exchange(c, first, good).json()["error"] == "invalid_grant"  # replayed
        _, answer = consent(c, authorize_query(first))
        late = code_of(answer)
        codes = table(cfg, "oauth_codes")
        codes.update(hashlib.sha256(late.encode()).hexdigest(), expires_at=time.time() - 1)
        assert exchange(c, first, late).json()["error"] == "invalid_grant"


def test_refreshing_rotates_the_token_and_a_reused_one_ends_the_whole_family(cfg, dist, spec, provider, monkeypatch):
    monkeypatch.setattr("contextgw.extensions.oauth.GRACE_SECONDS", 0)
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **ALICE)
        client_id = register(c).json()["client_id"]
        first = get_tokens(c, client_id)
        form = {"grant_type": "refresh_token", "client_id": client_id}
        second = c.post("/oauth/token", data={**form, "refresh_token": first["refresh_token"]}).json()
        assert second["access_token"] != first["access_token"] and second["refresh_token"] != first["refresh_token"]
        assert search(c, second["access_token"]).status_code == 200
        time.sleep(0.01)
        again = c.post("/oauth/token", data={**form, "refresh_token": first["refresh_token"]})  # the old one, reused
        assert again.json()["error"] == "invalid_grant"
        assert search(c, second["access_token"]).status_code == 401
        assert search(c, first["access_token"]).status_code == 401
        last = c.post("/oauth/token", data={**form, "refresh_token": second["refresh_token"]})
        assert last.json()["error"] == "invalid_grant"


def test_a_disabled_person_gets_no_new_tokens_and_loses_the_ones_they_have(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as admin, client(cfg, dist, spec) as bob:
        sign_in(bob, provider, **ENGINEER)
        sign_in(admin, provider, **ALICE)
        client_id = register(bob).json()["client_id"]
        tokens = get_tokens(bob, client_id)
        uid = next(p["id"] for p in admin.get("/cx/v1/admin/console/users", headers=MARK).json()["people"]
                   if p["email"] == "bob@example.com")
        admin.post("/cx/v1/admin/console/users/action", json={"id": uid, "action": "disable"}, headers=MARK)
        assert search(bob, tokens["access_token"]).status_code == 401
        refreshed = bob.post("/oauth/token", data={"grant_type": "refresh_token", "client_id": client_id,
                                                   "refresh_token": tokens["refresh_token"]})
        assert refreshed.json()["error"] == "invalid_grant"


def test_an_app_or_its_token_can_be_revoked(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **ALICE)
        client_id = register(c).json()["client_id"]
        one = get_tokens(c, client_id)
        assert c.post("/oauth/revoke", data={"token": one["access_token"], "client_id": client_id}).status_code == 200
        assert search(c, one["access_token"]).status_code == 401
        two = get_tokens(c, client_id)
        c.post("/oauth/revoke", data={"token": two["refresh_token"], "client_id": client_id})
        assert search(c, two["access_token"]).status_code == 401  # the whole family goes with its refresh token
        three = get_tokens(c, client_id)
        c.post("/oauth/revoke", data={"token": three["access_token"], "client_id": "client_someoneelse12345"})
        assert search(c, three["access_token"]).status_code == 200  # another client cannot revoke it


def test_an_administrator_lists_and_removes_apps(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **ALICE)
        client_id = register(c).json()["client_id"]
        tokens = get_tokens(c, client_id)
        apps = c.get("/cx/v1/admin/console/oauth/apps", headers=MARK).json()["apps"]
        assert [(a["id"], a["name"], a["tokens"]) for a in apps] == [(client_id, "Claude Desktop", 1)]
        gone = c.delete(f"/cx/v1/admin/console/oauth/apps/{client_id}", headers=MARK).json()
        assert gone["tokens_ended"] == 1 and search(c, tokens["access_token"]).status_code == 401
        refreshed = c.post("/oauth/token", data={"grant_type": "refresh_token", "client_id": client_id,
                                                 "refresh_token": tokens["refresh_token"]})
        assert refreshed.status_code == 401  # the client no longer exists
        assert c.delete(f"/cx/v1/admin/console/oauth/apps/{client_id}", headers=MARK).status_code == 404


def test_registration_is_rate_limited_per_address(cfg, dist, spec):
    with client(cfg, dist, spec) as c:
        answers = [register(c).status_code for _ in range(12)]
        assert answers[:10] == [201] * 10 and set(answers[10:]) == {429}


def test_the_tokens_endpoint_refuses_unknown_clients_and_grants(cfg, dist, spec):
    with client(cfg, dist, spec) as c:
        assert c.post("/oauth/token", data={"grant_type": "authorization_code", "client_id": "nope"}).status_code == 401
        client_id = register(c).json()["client_id"]
        assert c.post("/oauth/token", data={"grant_type": "password", "client_id": client_id}
                      ).json()["error"] == "unsupported_grant_type"
        assert json.loads(c.post("/oauth/token", data={"grant_type": "authorization_code", "client_id": client_id}
                                 ).text)["error"] == "invalid_grant"


DEVICE = "urn:ietf:params:oauth:grant-type:device_code"


def start_device(c, **more):
    return c.post("/oauth/device_authorization", data={"client_id": "cx-cli", **more})


def poll(c, device_code, **more):
    form = {"grant_type": DEVICE, "client_id": "cx-cli", "device_code": device_code, **more}
    return c.post("/oauth/token", data=form)


@pytest.fixture
def quick(monkeypatch):
    from contextgw.extensions import oauth
    monkeypatch.setattr(oauth, "DEVICE_INTERVAL", 0)  # the tests do not wait out the polling interval


def test_a_command_line_signs_in_with_a_code_the_person_approves(cfg, dist, spec, provider, quick):
    with client(cfg, dist, spec) as c, client(cfg, dist, spec) as browser:
        sign_in(browser, provider, **ALICE)
        began = start_device(c).json()
        assert began["user_code"].count("-") == 1 and began["interval"] == 0 and began["expires_in"] == 600
        assert began["verification_uri_complete"].endswith(f"/console/device?user_code={began['user_code']}")
        waiting = poll(c, began["device_code"])
        assert waiting.status_code == 400 and waiting.json()["error"] == "authorization_pending"
        seen = browser.get(f"/cx/v1/console/device?user_code={began['user_code'].lower()}").json()
        assert seen["client_name"] == "cx command line" and seen["person"] == "alice@example.com"
        assert browser.post("/cx/v1/console/device", json={"user_code": began["user_code"], "decision": "allow"}
                            ).status_code == 403  # the console's header is required
        ok = browser.post("/cx/v1/console/device", json={"user_code": began["user_code"], "decision": "allow"},
                          headers=MARK)
        assert ok.json()["status"] == "approved"
        tokens = poll(c, began["device_code"]).json()
        assert tokens["token_type"] == "Bearer" and tokens["refresh_token"]
        assert search(c, tokens["access_token"]).status_code == 200
        assert poll(c, began["device_code"]).json()["error"] == "invalid_grant"  # the answer is read once


def test_a_denied_expired_or_unknown_code_gets_nothing(cfg, dist, spec, provider, quick):
    with client(cfg, dist, spec) as c, client(cfg, dist, spec) as browser:
        sign_in(browser, provider, **ALICE)
        denied = start_device(c).json()
        browser.post("/cx/v1/console/device", json={"user_code": denied["user_code"], "decision": "deny"}, headers=MARK)
        assert poll(c, denied["device_code"]).json()["error"] == "access_denied"
        late = start_device(c).json()
        devices = table(replace(cfg, sso=spec), "oauth_devices")
        key = hashlib.sha256(late["device_code"].encode()).hexdigest()
        devices.update(key, expires_at=time.time() - 1)
        assert poll(c, late["device_code"]).json()["error"] == "expired_token"
        assert poll(c, "no-such-device-code").json()["error"] == "invalid_grant"
        assert browser.get("/cx/v1/console/device?user_code=ZZZZ-ZZZZ").status_code == 400


def test_polling_faster_than_the_interval_is_slowed_down(cfg, dist, spec):
    with client(cfg, dist, spec) as c:
        began = start_device(c).json()
        poll(c, began["device_code"])
        assert poll(c, began["device_code"]).json()["error"] == "slow_down"


def test_only_a_person_who_is_signed_in_can_approve_and_only_known_clients_can_ask(cfg, dist, spec):
    with client(cfg, dist, spec) as c:
        began = start_device(c).json()
        assert c.post("/cx/v1/console/device", json={"user_code": began["user_code"], "decision": "allow"},
                      headers=MARK).status_code == 400  # nobody is signed in
        assert c.post("/oauth/device_authorization", data={"client_id": "unknown"}).status_code == 401
        registered = register(c).json()["client_id"]  # a registered app is not a device client
        assert c.post("/oauth/device_authorization", data={"client_id": registered}).status_code == 401
        assert start_device(c, scope="cx:admin").json()["error"] == "invalid_scope"
        assert c.get("/.well-known/oauth-authorization-server").json()["device_authorization_endpoint"].endswith(
            "/oauth/device_authorization")


def test_cx_login_whoami_and_logout_against_a_gateway(cfg, dist, spec, provider, quick, tmp_path, monkeypatch):
    from contextgw.extensions import login_commands
    monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path / "config"))
    with client(cfg, dist, spec) as cli, client(cfg, dist, spec) as browser:
        sign_in(browser, provider, **ALICE)
        shown = []

        def approve(_seconds):  # the person opens the link while the command waits
            code = shown[0].split(" enter ")[1]
            browser.post("/cx/v1/console/device", json={"user_code": code, "decision": "allow"}, headers=MARK)

        tokens = login_commands.sign_in(cli, "", say=shown.append, sleep=approve)
        login_commands.keep("http://gateway", tokens)
        stored = login_commands.credentials()
        assert stored.stat().st_mode & 0o777 == 0o600 and "http://gateway" in json.loads(stored.read_text())
        assert login_commands.fresh(cli, "http://gateway") == tokens["access_token"]
        held = json.loads(stored.read_text())
        held["http://gateway"]["expires_at"] = 0  # run out: renewed with the refresh token
        stored.write_text(json.dumps(held))
        renewed = login_commands.fresh(cli, "http://gateway")
        assert renewed != tokens["access_token"] and search(cli, renewed).status_code == 200
        assert json.loads(stored.read_text())["http://gateway"]["expires_at"] > time.time()
        assert search(cli, tokens["access_token"]).status_code == 200  # the earlier access token lives until it expires
        with pytest.raises(SystemExit, match="cx login"):
            login_commands.fresh(cli, "http://elsewhere")


def test_a_refresh_retried_at_once_is_not_a_leak_but_a_later_reuse_is(cfg, dist, spec, provider, monkeypatch):
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **ALICE)
        client_id = register(c).json()["client_id"]
        first = get_tokens(c, client_id)
        form = {"grant_type": "refresh_token", "client_id": client_id, "refresh_token": first["refresh_token"]}
        assert c.post("/oauth/token", data=form).status_code == 200
        retry = c.post("/oauth/token", data=form)  # the answer was lost on the way, so the app asks again
        assert retry.status_code == 200 and "access_token" in retry.json()
        used = table(cfg, "oauth_refresh")
        key = "used:" + hashlib.sha256(first["refresh_token"].encode()).hexdigest()
        used.update(key, at=time.time() - 3600)
        assert c.post("/oauth/token", data=form).json()["error"] == "invalid_grant"  # long after: a leak


def test_an_app_that_names_no_scope_gets_search_only_and_a_person_may_allow_fewer(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **ALICE)
        client_id = register(c).json()["client_id"]
        query = authorize_query(client_id, scope="")
        token, answer = consent(c, query)
        details = c.get(f"/cx/v1/console/authorize?request={urllib.parse.quote(token)}").json()
        assert details["scopes"] == ["cx:search"] and details["verified"] is False
        assert details["registered_at"] > 0
        first = exchange(c, client_id, code_of(answer)).json()
        assert first["scope"] == "cx:search"
        token, _ = consent(c, authorize_query(client_id), decision="deny")
        wide = authorize_query(client_id, scope="cx:search cx:read cx:write")
        token, _ = consent(c, wide, decision="deny")
        more = c.post("/cx/v1/console/authorize", json={"request": token, "decision": "allow", "scopes": ["cx:admin"]},
                      headers=MARK)
        assert more.status_code == 400
        narrow = c.post("/cx/v1/console/authorize", json={"request": token, "decision": "allow", "scopes": ["cx:read"]},
                        headers=MARK)
        got = exchange(c, client_id, code_of(narrow)).json()
        assert got["scope"] == "cx:read"
        form = {"grant_type": "refresh_token", "client_id": client_id, "refresh_token": got["refresh_token"]}
        assert c.post("/oauth/token", data={**form, "scope": "cx:read cx:write"}).json()["error"] == "invalid_scope"


def test_the_authorization_response_names_the_issuer(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **ALICE)
        client_id = register(c).json()["client_id"]
        _, answer = consent(c, authorize_query(client_id))
        back = urllib.parse.parse_qs(urllib.parse.urlsplit(answer.json()["redirect"]).query)
        assert back["iss"] and back["state"] == ["st8"]
        assert c.get("/.well-known/oauth-authorization-server").json()["authorization_response_iss_parameter_supported"]


def test_unused_apps_expire_and_registrations_per_day_are_capped(cfg, dist, spec, provider, monkeypatch):
    monkeypatch.setattr("contextgw.extensions.oauth.REGISTER_PER_DAY", 3)
    with client(cfg, dist, spec) as c:
        ids = [register(c).json()["client_id"] for _ in range(3)]
        assert register(c).status_code == 503
        apps = table(cfg, "oauth_clients")
        apps.update(ids[0], created_at=int(time.time()) - 8 * 86400)  # never used, and a week old
        assert register(c).status_code == 201
        assert apps.get(ids[0]) is None


def test_a_person_sees_and_revokes_the_apps_they_allowed(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **ALICE)
        client_id = register(c).json()["client_id"]
        tokens = get_tokens(c, client_id)
        mine = c.get("/cx/v1/me/apps", headers=MARK).json()["apps"]
        assert [(a["id"], a["scopes"]) for a in mine] == [(client_id, ["cx:search", "cx:read"])]
        assert search(c, tokens["access_token"]).status_code == 200
        assert c.delete(f"/cx/v1/me/apps/{client_id}", headers=MARK).status_code == 200
        assert search(c, tokens["access_token"]).status_code == 401
        assert c.get("/cx/v1/me/apps", headers=MARK).json()["apps"] == []
        assert c.delete(f"/cx/v1/me/apps/{client_id}", headers=MARK).status_code == 404


def test_a_malformed_consent_answer_is_an_error_not_a_crash(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **ALICE)
        for path in ("/cx/v1/console/authorize", "/cx/v1/console/device"):
            r = c.post(path, content=b"{not json", headers=MARK)
            assert r.status_code == 400, (path, r.status_code)


def test_oauth_steps_are_audited_with_the_app_and_scopes(cfg, dist, spec, provider):
    with client(cfg, dist, spec) as c:
        sign_in(c, provider, **ALICE)
        client_id = register(c).json()["client_id"]
        tokens = get_tokens(c, client_id)
        c.post("/oauth/revoke", data={"token": tokens["refresh_token"], "client_id": client_id})
        c.post("/oauth/revoke", data={"token": "nothing", "client_id": client_id})
        lines = [json.loads(line) for line in Path(cfg.audit).read_text().splitlines()]
        by_op = {}
        for line in lines:
            by_op.setdefault(line["op"], []).append(line)
        assert by_op["oauth_register"][0]["client_id"] == client_id
        assert by_op["oauth_consent"][0]["scopes"] == ["cx:search", "cx:read"] and by_op["oauth_consent"][0]["consent"]
        assert by_op["oauth_token"][0]["client_id"] == client_id
        assert [line.get("error") for line in by_op["oauth_revoke"]] == [None, "no_match"]
