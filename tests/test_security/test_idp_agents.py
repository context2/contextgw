# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Agent tokens issued through the identity provider: the console provisions each agent as a user there and gets
its token with the password grant; that user's tokens are that agent, with the groups and scopes given in the
console, until it is renewed or revoked."""
import base64
import json
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs

import jwt
import pytest
from joserfc.jwk import RSAKey

from contextgw.core.config import Config
from contextgw.core.model import ContextgwError
from contextgw.guardrails import identity, idp


class FakeIdp:
    """Discovery, the client credentials and password grants, SCIM 2.0 users and a JWKS, like Asgardeo: a user's
    token has `sub` set to the user's id and `aud` and `azp` to the application's client id."""

    def __init__(self):
        self.key = RSAKey.generate_key(2048, {"kid": "k1", "use": "sig", "alg": "RS256"})
        self.users: dict[str, dict] = {}  # id -> userName and password
        self.deleted, self.refuse_users = [], False
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def _send(self, status, body):
                data = json.dumps(body).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def _app(self):
                user, _, secret = base64.b64decode(self.headers["Authorization"].split()[1]).decode().partition(":")
                return user == "app" and secret == "app-secret"

            def _admin(self):
                return self.headers.get("Authorization") == "Bearer admin-token"

            def do_GET(self):
                if self.path.endswith("/.well-known/openid-configuration"):
                    return self._send(200, {"issuer": fake.issuer, "token_endpoint": f"{fake.url}/oauth2/token",
                                            "jwks_uri": f"{fake.url}/jwks"})
                if self.path == "/jwks":
                    return self._send(200, {"keys": [fake.key.as_dict(private=False)]})
                self._send(404, {})

            def do_POST(self):
                body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
                if self.path == "/oauth2/token":
                    if not self._app():
                        return self._send(401, {"error": "invalid_client"})
                    form = {k: v[0] for k, v in parse_qs(body.decode()).items()}
                    if form["grant_type"] == "client_credentials":
                        return self._send(200, {"access_token": "admin-token", "expires_in": 3600})
                    found = [uid for uid, u in fake.users.items()
                             if u["userName"] == form["username"] and u["password"] == form["password"]]
                    if form["grant_type"] != "password" or not found:
                        return self._send(400, {"error": "invalid_grant"})
                    return self._send(200, {"access_token": fake.token_for(found[0]), "expires_in": 600})
                if self.path == "/scim2/Users":
                    if not self._admin() or fake.refuse_users:
                        return self._send(403, {"detail": "Operation is not permitted"})
                    asked = json.loads(body)
                    uid = str(uuid.uuid4())
                    fake.users[uid] = {"userName": asked["userName"], "password": asked["password"]}
                    return self._send(201, {"id": uid, "userName": asked["userName"],
                                            "meta": {"location": f"{fake.url}/scim2/Users/{uid}"}})
                self._send(404, {})

            def do_PATCH(self):
                body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)))
                uid = self.path.rsplit("/", 1)[-1]
                if not self._admin() or uid not in fake.users:
                    return self._send(404, {"detail": "no such user"})
                fake.users[uid]["password"] = body["Operations"][0]["value"]["password"]
                self._send(200, {"id": uid})

            def do_DELETE(self):
                uid = self.path.rsplit("/", 1)[-1]
                fake.deleted.append(uid)
                fake.users.pop(uid, None)
                self._send(204, {})

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_port}"
        self.issuer = f"{self.url}/oauth2/token"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def token_for(self, sub: str, aud: str = "app", iat: int | None = None) -> str:
        now = int(time.time()) if iat is None else iat
        return jwt.encode({"iss": self.issuer, "sub": sub, "aud": aud, "azp": "app", "iat": now, "exp": now + 600},
                          self.key.as_pem(private=True), "RS256", headers={"kid": "k1"})


@pytest.fixture
def fake():
    server = FakeIdp()
    identity.metadata.cache_clear()
    idp._admin.clear()
    yield server
    server.server.shutdown()
    identity.metadata.cache_clear()


@pytest.fixture
def cfg(fake, tmp_path):
    """The gateway's own key set as the default issuer, and the fake IdP trusted beside it."""
    keys = identity.ensure_dev_keys(tmp_path / "keys")
    return Config({}, "https://dev.local", "cx", str(keys), audit=str(tmp_path / "audit.jsonl"),
                  identity_provider={"issuer": fake.issuer, "jwks": "auto", "client_id": "app",
                                     "client_secret": "env:TEST_IDP_SECRET"})


@pytest.fixture(autouse=True)
def secret(monkeypatch):
    monkeypatch.setenv("TEST_IDP_SECRET", "app-secret")


def test_an_agent_is_provisioned_as_a_user_and_its_token_is_that_agent(fake, cfg):
    made = idp.issue(cfg, "support-bot", ["support"], ["cx:search"])
    assert set(made) == {"token", "expires_in", "user_id"}  # one token for the agent, no client or password
    assert fake.users[made["user_id"]]["userName"] == "support-bot"
    p = identity.authenticate(f"Bearer {made['token']}", cfg)
    assert p.agent == "support-bot" and p.user is None
    assert "group:support" in p.groups and p.scopes == ("cx:search",)
    entry = idp.agents(cfg)[made["user_id"]]
    assert entry["agent"] == "support-bot" and "password" not in json.dumps(entry)  # the password is never stored


def test_renewing_gets_a_new_token_and_refuses_the_earlier_ones(fake, cfg):
    made = idp.issue(cfg, "support-bot", [], [])
    old = fake.token_for(made["user_id"], iat=int(time.time()) - 5)
    fresh = idp.renew(cfg, made["user_id"])
    assert identity.authenticate(f"Bearer {fresh['token']}", cfg).agent == "support-bot"
    with pytest.raises(ContextgwError) as e:
        identity.authenticate(f"Bearer {old}", cfg)
    assert e.value.code == "unauthenticated"


def test_revoking_refuses_the_agents_tokens_and_deletes_its_user_at_the_idp(fake, cfg):
    made = idp.issue(cfg, "support-bot", [], [])
    assert idp.revoke(cfg, made["user_id"])["revoked_at"]
    with pytest.raises(ContextgwError) as e:
        identity.authenticate(f"Bearer {made['token']}", cfg)
    assert e.value.code == "unauthenticated"
    assert fake.deleted == [made["user_id"]]
    assert idp.revoke(cfg, "never-provisioned") is None
    with pytest.raises(ContextgwError, match="cannot be renewed"):
        idp.renew(cfg, made["user_id"])


def test_a_token_for_another_application_is_refused(fake, cfg):
    with pytest.raises(ContextgwError) as e:  # its aud is neither the gateway's audience nor its application
        identity.authenticate(f"Bearer {fake.token_for('someone', aud='other-app')}", cfg)
    assert e.value.code == "unauthenticated"


def test_an_idp_that_refuses_the_user_says_so_and_records_nothing(fake, cfg):
    fake.refuse_users = True
    with pytest.raises(ContextgwError, match="refused to create support-bot: Operation is not permitted"):
        idp.issue(cfg, "support-bot", [], [])
    assert idp.agents(cfg) == {}


def test_a_wrong_application_secret_is_a_plain_error(fake, cfg, monkeypatch):
    monkeypatch.setenv("TEST_IDP_SECRET", "wrong")
    with pytest.raises(ContextgwError, match="refused the token request: invalid_client"):
        idp.issue(cfg, "support-bot", [], [])


def test_scim_is_found_from_an_asgardeo_style_issuer_or_must_be_set():
    assert idp._scim_default("https://api.asgardeo.io/t/acme/oauth2/token") == "https://api.asgardeo.io/t/acme/scim2"
    assert idp._scim_default("https://idp.example.com/realms/acme") is None


def test_the_default_issuer_keeps_working_beside_the_idp(fake, cfg, tmp_path):
    local = identity.mint(tmp_path / "keys", "dev-assistant", groups=["engineering"], aud="cx", iss="https://dev.local")
    p = identity.authenticate(f"Bearer {local}", cfg)
    assert p.agent == "dev-assistant" and "group:engineering" in p.groups


def test_a_token_never_passes_by_naming_the_issuer_whose_key_did_not_sign_it(fake, cfg, tmp_path):
    now = int(time.time())
    local_key = (tmp_path / "keys" / "private.pem").read_bytes()
    claiming_idp = jwt.encode({"iss": fake.issuer, "sub": "x", "aud": "cx", "exp": now + 60}, local_key, "RS256",
                              headers={"kid": "dev"})
    claiming_local = jwt.encode({"iss": "https://dev.local", "sub": "x", "aud": "cx", "exp": now + 60},
                                fake.key.as_pem(private=True), "RS256", headers={"kid": "k1"})
    for forged in (claiming_idp, claiming_local):
        with pytest.raises(ContextgwError) as e:
            identity.authenticate(f"Bearer {forged}", cfg)
        assert e.value.code == "unauthenticated"


def test_any_idp_token_for_the_gateways_audience_is_trusted_as_its_subject(fake, cfg):
    now = int(time.time())
    person = jwt.encode({"iss": fake.issuer, "sub": "alice", "aud": "cx", "exp": now + 60, "groups": ["admins"]},
                        fake.key.as_pem(private=True), "RS256", headers={"kid": "k1"})
    p = identity.authenticate(f"Bearer {person}", cfg)
    assert p.agent == "alice" and "group:admins" in p.groups


def test_without_a_provider_nothing_changes(tmp_path):
    plain = Config({}, "https://dev.local", "cx", "jwks.json", audit=str(tmp_path / "audit.jsonl"))
    assert not idp.enabled(plain) and not idp.trusted(plain) and idp.audiences(plain) == ["cx"]
    assert idp.principal(plain, {"sub": "anyone"}) is None
