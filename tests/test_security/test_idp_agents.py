# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Agent tokens issued through the identity provider: the console creates each agent as an agent identity there and
signs it in with its agent ID and secret; that agent's tokens are the agent here, with the groups and scopes given
in the console, until it is renewed or revoked."""
import base64
import hashlib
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

AGENT = "urn:scim:wso2:agent:schema"


class FakeIdp:
    """Like Asgardeo: discovery, a JWKS, the SCIM 2.0 Agents API, app-native authentication (authorize with
    response_mode=direct, then authn) and the token endpoint. An agent's token has `sub` set to its agent id and
    `aud` and `azp` to the application's client id."""

    def __init__(self):
        self.key = RSAKey.generate_key(2048, {"kid": "k1", "use": "sig", "alg": "RS256"})
        self.agents: dict[str, dict] = {}  # id -> secret and profile
        self.flows: dict[str, str] = {}  # flow id -> code challenge
        self.codes: dict[str, tuple[str, str]] = {}  # code -> agent id and code challenge
        self.deleted, self.refuse_agents = [], False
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
                                            "authorization_endpoint": f"{fake.url}/oauth2/authorize",
                                            "jwks_uri": f"{fake.url}/jwks"})
                if self.path == "/jwks":
                    return self._send(200, {"keys": [fake.key.as_dict(private=False)]})
                self._send(404, {})

            def do_POST(self):
                body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
                form = {k: v[0] for k, v in parse_qs(body.decode()).items()}
                if self.path == "/oauth2/authorize":
                    if not self.headers.get("Authorization") or not self._app():  # a confidential client
                        return self._send(401, {"error": "invalid_client",
                                                "error_description": "Unsupported client authentication mechanism"})
                    if form.get("response_mode") != "direct" or form.get("client_id") != "app":
                        return self._send(400, {"error": "invalid_request"})
                    flow = str(uuid.uuid4())
                    fake.flows[flow] = form["code_challenge"]
                    return self._send(200, {"flowId": flow, "flowStatus": "INCOMPLETE", "nextStep": {
                        "authenticators": [{"authenticatorId": "basic", "requiredParams": ["username", "password"]}]}})
                if self.path == "/oauth2/authn":
                    asked = json.loads(body)
                    params = asked["selectedAuthenticator"]["params"]
                    agent = fake.agents.get(params["username"])
                    if asked["flowId"] not in fake.flows or not agent or agent["secret"] != params["password"]:
                        return self._send(200, {"flowStatus": "INCOMPLETE", "nextStep": {
                            "messages": [{"message": "Invalid username or password."}]}})
                    code = str(uuid.uuid4())
                    fake.codes[code] = (params["username"], fake.flows.pop(asked["flowId"]))
                    return self._send(200, {"flowStatus": "SUCCESS_COMPLETED", "authData": {"code": code}})
                if self.path == "/oauth2/token":
                    if not self._app():
                        return self._send(401, {"error": "invalid_client"})
                    if form["grant_type"] == "client_credentials":
                        return self._send(200, {"access_token": "admin-token", "expires_in": 3600})
                    agent_id, challenge = fake.codes.pop(form.get("code", ""), (None, None))
                    proof = base64.urlsafe_b64encode(hashlib.sha256(form.get("code_verifier", "").encode())
                                                     .digest()).rstrip(b"=").decode()
                    if form["grant_type"] != "authorization_code" or not agent_id or proof != challenge:
                        return self._send(400, {"error": "invalid_grant"})
                    return self._send(200, {"access_token": fake.token_for(agent_id), "expires_in": 600})
                if self.path == "/scim2/Agents":
                    if not self._admin() or fake.refuse_agents:
                        return self._send(403, {"detail": "Operation is not permitted"})
                    profile = json.loads(body)[AGENT]
                    agent_id = str(uuid.uuid4())
                    fake.agents[agent_id] = {"secret": "K#B79pB%dq*v7sE!", "profile": profile}
                    return self._send(201, {"id": agent_id, "userName": f"AGENT/{agent_id}",
                                            "password": fake.agents[agent_id]["secret"], AGENT: profile,
                                            "meta": {"location": f"{fake.url}/scim2/Agents/{agent_id}"}})
                self._send(404, {})

            def do_PATCH(self):
                body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)))
                agent_id = self.path.rsplit("/", 1)[-1]
                if not self._admin() or agent_id not in fake.agents:
                    return self._send(404, {"detail": "no such agent"})
                operation = body["Operations"][0]
                assert operation["path"] == "password"
                fake.agents[agent_id]["secret"] = operation["value"]
                self._send(200, {"id": agent_id})

            def do_DELETE(self):
                agent_id = self.path.rsplit("/", 1)[-1]
                fake.deleted.append(agent_id)
                fake.agents.pop(agent_id, None)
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
                                     "client_secret": "env:TEST_IDP_SECRET", "owner": "owner-id@acme",
                                     "redirect_uri": "https://cx.example.com/callback"})


@pytest.fixture(autouse=True)
def secret(monkeypatch):
    monkeypatch.setenv("TEST_IDP_SECRET", "app-secret")


def test_an_agent_is_created_at_the_idp_and_its_token_is_that_agent(fake, cfg):
    made = idp.issue(cfg, "support-bot", ["support"], ["cx:search"])
    assert set(made) == {"token", "expires_in", "agent_id"}  # one token for the agent, no client or secret
    profile = fake.agents[made["agent_id"]]["profile"]
    assert profile == {"DisplayName": "support-bot", "Description": "Context Gateway agent", "Owner": "owner-id@acme"}
    p = identity.authenticate(f"Bearer {made['token']}", cfg)
    assert p.agent == "support-bot" and p.user is None
    assert "group:support" in p.groups and p.scopes == ("cx:search",)
    entry = idp.agents(cfg)[made["agent_id"]]
    assert entry["agent"] == "support-bot" and "K#B79pB" not in json.dumps(entry)  # the secret is never stored


def test_renewing_sets_a_new_secret_gets_a_new_token_and_refuses_the_earlier_ones(fake, cfg):
    made = idp.issue(cfg, "support-bot", [], [])
    old = fake.token_for(made["agent_id"], iat=int(time.time()) - 5)
    fresh = idp.renew(cfg, made["agent_id"])
    assert fake.agents[made["agent_id"]]["secret"] != "K#B79pB%dq*v7sE!"
    assert identity.authenticate(f"Bearer {fresh['token']}", cfg).agent == "support-bot"
    with pytest.raises(ContextgwError) as e:
        identity.authenticate(f"Bearer {old}", cfg)
    assert e.value.code == "unauthenticated"


def test_revoking_refuses_the_agents_tokens_and_deletes_it_at_the_idp(fake, cfg):
    made = idp.issue(cfg, "support-bot", [], [])
    assert idp.revoke(cfg, made["agent_id"])["revoked_at"]
    with pytest.raises(ContextgwError) as e:
        identity.authenticate(f"Bearer {made['token']}", cfg)
    assert e.value.code == "unauthenticated"
    assert fake.deleted == [made["agent_id"]]
    assert idp.revoke(cfg, "never-created") is None
    with pytest.raises(ContextgwError, match="cannot be renewed"):
        idp.renew(cfg, made["agent_id"])


def test_an_agent_registered_as_an_oauth_client_by_0_2_1_still_authenticates(fake, cfg):
    idp._save(cfg, {"old-client": {"agent": "legacy-bot", "groups": [], "scopes": [], "issued_at": 1,
                                   "revoked_at": None, "location": f"{fake.url}/register/old-client"}})
    legacy = jwt.encode({"iss": fake.issuer, "sub": "old-client", "aud": "old-client", "azp": "old-client",
                         "exp": int(time.time()) + 60}, fake.key.as_pem(private=True), "RS256", headers={"kid": "k1"})
    with pytest.raises(ContextgwError):  # its aud was its own client id, which is no longer an audience
        identity.authenticate(f"Bearer {legacy}", cfg)
    assert idp.principal(cfg, {"sub": "old-client"}).agent == "legacy-bot"
    with pytest.raises(ContextgwError, match="registered as an OAuth client"):
        idp.renew(cfg, "old-client")


def test_a_token_for_another_application_is_refused(fake, cfg):
    with pytest.raises(ContextgwError) as e:  # its aud is neither the gateway's audience nor its application
        identity.authenticate(f"Bearer {fake.token_for('someone', aud='other-app')}", cfg)
    assert e.value.code == "unauthenticated"


def test_an_idp_that_refuses_the_agent_says_so_and_records_nothing(fake, cfg):
    fake.refuse_agents = True
    with pytest.raises(ContextgwError, match="refused to create support-bot: Operation is not permitted"):
        idp.issue(cfg, "support-bot", [], [])
    assert idp.agents(cfg) == {}


def test_a_wrong_application_secret_is_a_plain_error(fake, cfg, monkeypatch):
    monkeypatch.setenv("TEST_IDP_SECRET", "wrong")
    with pytest.raises(ContextgwError, match="refused the token request: invalid_client"):
        idp.issue(cfg, "support-bot", [], [])


def test_endpoints_are_found_from_an_asgardeo_issuer(monkeypatch, tmp_path):
    monkeypatch.setattr(identity, "metadata", lambda issuer: {})
    audit = str(tmp_path / "audit.jsonl")
    asgardeo = Config({}, "https://dev.local", "cx", "jwks.json", audit=audit, identity_provider={
        "issuer": "https://api.asgardeo.io/t/acme/oauth2/token", "client_id": "app", "client_secret": "x",
        "redirect_uri": "https://cx.example.com/callback"})
    s = idp._settings(asgardeo)
    assert s["authn_url"] == "https://api.asgardeo.io/t/acme/oauth2/authn"
    assert s["scim_url"] == "https://api.asgardeo.io/t/acme/scim2"
    elsewhere = Config({}, "https://dev.local", "cx", "jwks.json", audit=audit, identity_provider={
        "issuer": "https://idp.example.com/realms/acme", "client_id": "app", "client_secret": "x",
        "redirect_uri": "https://cx.example.com/callback"})
    with pytest.raises(ContextgwError, match="set identity.provider"):
        idp._settings(elsewhere)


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


def test_the_provider_is_named_from_its_issuer_or_its_name():
    named = lambda **spec: idp.name(Config({}, "https://dev.local", "cx", "auto", identity_provider=spec))  # noqa: E731
    assert named(issuer="https://api.asgardeo.io/t/acme/oauth2/token") == "Asgardeo"
    assert named(issuer="https://is.acme.com/oauth2/token") == "WSO2 Identity Server"
    assert named(issuer="https://login.acme.com") == "Identity Provider"
    assert named(issuer="https://login.acme.com", name="Acme Login") == "Acme Login"
    assert idp.name(Config({}, "https://dev.local", "cx", "auto")) is None
