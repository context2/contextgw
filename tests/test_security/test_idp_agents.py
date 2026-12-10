# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Agent tokens issued through the identity provider: the console registers a client per agent, and that client's
tokens are that agent, with the groups and scopes given in the console, until it is revoked."""
import base64
import json
import secrets
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import jwt
import pytest
from joserfc.jwk import RSAKey

from contextgw.core.config import Config
from contextgw.core.model import ContextgwError
from contextgw.guardrails import identity, idp


class FakeIdp:
    """Discovery, client credentials, Dynamic Client Registration and a JWKS, like Asgardeo: an agent's token has
    `aud`, `azp` and `sub` set to its client id."""

    def __init__(self):
        self.key = RSAKey.generate_key(2048, {"kid": "k1", "use": "sig", "alg": "RS256"})
        self.clients = {"admin": "admin-secret"}
        self.deleted, self.refuse_registration = [], False
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def _send(self, status, body):
                data = json.dumps(body).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def _client(self):
                user, _, secret = base64.b64decode(self.headers["Authorization"].split()[1]).decode().partition(":")
                return user if fake.clients.get(user) == secret else None

            def do_GET(self):
                if self.path.endswith("/.well-known/openid-configuration"):
                    return self._send(200, {"issuer": fake.issuer, "token_endpoint": f"{fake.url}/token",
                                            "registration_endpoint": f"{fake.url}/register",
                                            "jwks_uri": f"{fake.url}/jwks"})
                if self.path == "/jwks":
                    return self._send(200, {"keys": [fake.key.as_dict(private=False)]})
                self._send(404, {})

            def do_POST(self):
                body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
                if self.path == "/token":
                    client = self._client()
                    if not client:
                        return self._send(401, {"error": "invalid_client"})
                    if client == "admin":
                        return self._send(200, {"access_token": "admin-token", "expires_in": 3600})
                    now = int(time.time())
                    claims = {"iss": fake.issuer, "sub": client, "aud": client, "azp": client, "iat": now,
                              "exp": now + 600, "scope": dict(p.split("=") for p in body.decode().split("&"))
                              .get("scope", "").replace("+", " ").replace("%3A", ":")}
                    token = jwt.encode(claims, fake.key.as_pem(private=True), "RS256", headers={"kid": "k1"})
                    return self._send(200, {"access_token": token, "expires_in": 600})
                if self.path == "/register":
                    if self.headers.get("Authorization") != "Bearer admin-token" or fake.refuse_registration:
                        return self._send(403, {"error": "insufficient_scope"})
                    asked = json.loads(body)
                    assert asked["grant_types"] == ["client_credentials"]
                    client_id, secret = secrets.token_urlsafe(12), secrets.token_urlsafe(24)
                    fake.clients[client_id] = secret
                    return self._send(201, {"client_id": client_id, "client_secret": secret,
                                            "client_name": asked["client_name"]})
                self._send(404, {})

            def do_DELETE(self):
                client_id = self.path.rsplit("/", 1)[-1]
                fake.deleted.append(client_id)
                fake.clients.pop(client_id, None)
                self._send(204, {})

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_port}"
        self.issuer = f"{self.url}/oauth2/token"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def token_for(self, client_id: str) -> str:
        now = int(time.time())
        return jwt.encode({"iss": self.issuer, "sub": client_id, "aud": client_id, "azp": client_id, "iat": now,
                           "exp": now + 600}, self.key.as_pem(private=True), "RS256", headers={"kid": "k1"})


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
                  identity_provider={"issuer": fake.issuer, "jwks": "auto", "client_id": "admin",
                                     "client_secret": "env:TEST_IDP_SECRET"})


@pytest.fixture(autouse=True)
def secret(monkeypatch):
    monkeypatch.setenv("TEST_IDP_SECRET", "admin-secret")


def test_an_agent_issued_through_the_idp_is_that_agent_with_its_groups_and_scopes(fake, cfg):
    made = idp.issue(cfg, "support-bot", ["support"], ["cx:search"])
    assert made["client_secret"] and made["token_url"] == f"{fake.url}/token"
    p = identity.authenticate(f"Bearer {made['token']}", cfg)
    assert p.agent == "support-bot" and p.user is None
    assert "group:support" in p.groups and p.scopes == ("cx:search",)
    # the agent renews its own token with its client credentials, and is still itself
    again = fake.token_for(made["client_id"])
    assert identity.authenticate(f"Bearer {again}", cfg).agent == "support-bot"
    entry = idp.agents(cfg)[made["client_id"]]
    assert entry["agent"] == "support-bot" and "secret" not in json.dumps(entry)  # the secret is never stored


def test_revoking_refuses_the_agents_tokens_and_deletes_its_client_at_the_idp(fake, cfg):
    made = idp.issue(cfg, "support-bot", [], [])
    assert idp.revoke(cfg, made["client_id"])["revoked_at"]
    with pytest.raises(ContextgwError) as e:
        identity.authenticate(f"Bearer {made['token']}", cfg)
    assert e.value.code == "unauthenticated"
    assert fake.deleted == [made["client_id"]]
    assert idp.revoke(cfg, "never-registered") is None


def test_a_client_not_registered_here_is_refused(fake, cfg):
    fake.clients["outsider"] = "x"
    with pytest.raises(ContextgwError) as e:  # its aud is its own client id, which is not this gateway's
        identity.authenticate(f"Bearer {fake.token_for('outsider')}", cfg)
    assert e.value.code == "unauthenticated"


def test_an_idp_that_refuses_registration_says_so_and_registers_nothing(fake, cfg):
    fake.refuse_registration = True
    with pytest.raises(ContextgwError, match="refused to register support-bot: insufficient_scope"):
        idp.issue(cfg, "support-bot", [], [])
    assert idp.agents(cfg) == {}


def test_a_wrong_admin_secret_is_a_plain_error(fake, cfg, monkeypatch):
    monkeypatch.setenv("TEST_IDP_SECRET", "wrong")
    with pytest.raises(ContextgwError, match="refused the client: invalid_client"):
        idp.issue(cfg, "support-bot", [], [])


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
