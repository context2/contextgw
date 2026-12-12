# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Authentication: signatures, key rotation, expiry, issuer, audience, delegation and spoofing."""
import base64
import hashlib
import hmac
import json
import os
import threading
import time
from dataclasses import replace
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from fastapi.testclient import TestClient
from joserfc.jwk import RSAKey

from contextgw.core.model import ContextgwError, Principal
from contextgw.gateway.main import build_app
from contextgw.guardrails.identity import authenticate
from contextgw.providers.sql import ENGINES, engine

from ..conftest import DSN, reachable
from ..test_api.test_mcp import mcp, server_url  # noqa: F401  (server_url is a fixture)


def rejected(cfg, token: str) -> str:
    with pytest.raises(ContextgwError) as e:
        authenticate(f"Bearer {token}", cfg)
    assert e.value.code == "unauthenticated" and e.value.status == 401
    return e.value.message


def b64(data: dict | bytes) -> str:
    raw = data if isinstance(data, bytes) else json.dumps(data).encode()
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def new_key(kid: str) -> RSAKey:
    return RSAKey.generate_key(2048, {"kid": kid, "use": "sig", "alg": "RS256"})


def signed(key: RSAKey, cfg, sub: str = "dev-assistant", **claims) -> str:
    now = int(time.time())
    body = {"sub": sub, "aud": cfg.audience, "iss": cfg.issuer, "exp": now + 600, **claims}
    return jwt.encode(body, key.as_pem(private=True), "RS256", headers={"kid": key.kid})


# Signature validation

def test_tampered_payload_is_rejected(cfg, claims_token):
    header, _, sig = claims_token(groups=[]).split(".")
    forged = b64({"sub": "dev-assistant", "aud": cfg.audience, "iss": cfg.issuer, "exp": int(time.time()) + 600,
                  "groups": ["security", "admins"]})
    rejected(cfg, f"{header}.{forged}.{sig}")


def test_tampered_signature_is_rejected(cfg, claims_token):
    header, body, sig = claims_token().split(".")
    rejected(cfg, f"{header}.{body}.{sig[:-4]}AAAA")
    rejected(cfg, f"{header}.{body}.")  # signature stripped


def test_unsigned_alg_none_is_rejected(cfg):
    body = {"sub": "dev-assistant", "aud": cfg.audience, "iss": cfg.issuer, "exp": int(time.time()) + 600}
    rejected(cfg, f"{b64({'alg': 'none', 'typ': 'JWT', 'kid': 'dev'})}.{b64(body)}.")


def test_hmac_signed_with_the_public_key_is_rejected(cfg):
    """Algorithm confusion: an HS256 token keyed with the published RSA key must not verify."""
    public = jwt.PyJWK(json.loads(Path(cfg.jwks).read_text())["keys"][0]).key
    pem = public.public_bytes(Encoding.PEM, PublicFormat.SubjectPublicKeyInfo)
    body = {"sub": "dev-assistant", "aud": cfg.audience, "iss": cfg.issuer, "exp": int(time.time()) + 600}
    header, payload = b64({"alg": "HS256", "typ": "JWT", "kid": "dev"}), b64(body)
    sig = b64(hmac.new(pem, f"{header}.{payload}".encode(), hashlib.sha256).digest())
    rejected(cfg, f"{header}.{payload}.{sig}")


def test_unknown_signing_key_and_kid_are_rejected(cfg):
    rejected(cfg, signed(new_key("dev"), cfg))  # right kid, wrong key
    rejected(cfg, signed(new_key("other"), cfg))  # a kid the key set does not have


# JWKS rotation

def test_rotated_key_file_is_picked_up_and_retired_keys_stop_verifying(cfg, claims_token):
    old = claims_token()
    assert authenticate(f"Bearer {old}", cfg).agent == "dev-assistant"
    path, k2 = Path(cfg.jwks), new_key("k2")
    current = json.loads(path.read_text())["keys"]

    def publish(keys: list) -> None:
        path.write_text(json.dumps({"keys": keys}))
        stamp = path.stat().st_mtime + 5  # a later modification time, as a real rotation would have
        os.utime(path, (stamp, stamp))

    publish([*current, k2.as_dict(private=False)])  # step 1: publish the new key next to the old one
    assert authenticate(f"Bearer {signed(k2, cfg)}", cfg).agent == "dev-assistant"
    assert authenticate(f"Bearer {old}", cfg).agent == "dev-assistant"
    publish([k2.as_dict(private=False)])  # step 2: retire the old key
    rejected(cfg, old)
    assert authenticate(f"Bearer {signed(k2, cfg)}", cfg).agent == "dev-assistant"


@pytest.fixture
def jwks_server():
    """A JWKS endpoint whose keys a test can rotate."""
    state = {"keys": [], "hits": 0}

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            state["hits"] += 1
            body = json.dumps({"keys": state["keys"]}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}/jwks.json", state
    server.shutdown()


@pytest.fixture
def clock(monkeypatch):
    """Monotonic time as PyJWT's key-set cache sees it; tests move it forward."""
    now = [time.monotonic()]
    fake = SimpleNamespace(monotonic=lambda: now[0], time=time.time, sleep=time.sleep)
    for module in ("jwt.jwks_client", "jwt.jwk_set_cache", "jwt.api_jwk"):
        if hasattr(__import__(module, fromlist=["x"]), "time"):
            monkeypatch.setattr(f"{module}.time", fake)
    return now


def test_remote_jwks_rotation(cfg, jwks_server, clock):
    url, state = jwks_server
    cfg = replace(cfg, jwks=url)
    k1, k2 = new_key("k1"), new_key("k2")
    state["keys"] = [k1.as_dict(private=False)]
    assert authenticate(f"Bearer {signed(k1, cfg)}", cfg).agent == "dev-assistant"
    state["keys"] = [k1.as_dict(private=False), k2.as_dict(private=False)]
    clock[0] += 31  # past the refetch cooldown: an unknown kid fetches the key set again
    assert authenticate(f"Bearer {signed(k2, cfg)}", cfg).agent == "dev-assistant"
    state["keys"] = [k2.as_dict(private=False)]  # k1 is revoked at the identity provider
    clock[0] += 301  # the cached key set expires
    rejected(cfg, signed(k1, cfg))
    assert authenticate(f"Bearer {signed(k2, cfg)}", cfg).agent == "dev-assistant"


def test_unreachable_jwks_fails_closed(cfg, claims_token):
    rejected(replace(cfg, jwks="http://127.0.0.1:9/jwks.json"), claims_token())
    rejected(replace(cfg, jwks=str(Path(cfg.jwks).parent / "missing.json")), claims_token())


# Expired and malformed tokens

@pytest.mark.parametrize("claims", [
    {"exp": int(time.time()) - 1},
    {"nbf": int(time.time()) + 3600},
    {"sub": ""}, {"sub": 42}, {"sub": ["dev-assistant"]},
    {"act": "alice"}, {"act": {"client": "x"}}, {"act": {"sub": ""}}, {"on_behalf_of": 7},
    {"groups": "engineering"}, {"groups": [["engineering"]]}, {"roles": [None]},
])
def test_expired_or_malformed_claims_are_rejected(cfg, claims_token, claims):
    rejected(cfg, claims_token(**claims))


@pytest.mark.parametrize("missing", ["exp", "sub", "aud", "iss"])
def test_required_claims(cfg, claims_token, missing):
    rejected(cfg, claims_token(drop=(missing,)))


@pytest.mark.parametrize("token", ["a.b.c", "....", "x" * 5000, b64({"alg": "RS256"}) + ".e30.", "e30.e30.e30",
                                   "Bearer token", "\x00\x01"])
def test_malformed_tokens_are_rejected(cfg, token):
    rejected(cfg, token)


# Issuer and audience

@pytest.mark.parametrize("claims", [{"iss": "https://evil.example"}, {"iss": "https://dev.local/"},
                                    {"iss": "HTTPS://DEV.LOCAL"}, {"iss": ["https://dev.local"]}])
def test_issuer_must_match_exactly(cfg, claims_token, claims):
    rejected(cfg, claims_token(**claims))


@pytest.mark.parametrize("aud", ["someone-else", "CX", ["other", "another"], []])
def test_audience_must_include_this_provider(cfg, claims_token, aud):
    rejected(cfg, claims_token(aud=aud))


def test_an_audience_list_naming_this_provider_is_accepted(cfg, claims_token):
    assert authenticate(f"Bearer {claims_token(aud=['other', cfg.audience])}", cfg).agent == "dev-assistant"


# Delegated identity (RFC 8693 `act`: `sub` is the agent, `act.sub` the user it acts for)

def test_act_claim_makes_the_user_the_delegating_party(cfg, claims_token):
    p = authenticate(f"Bearer {claims_token(act={'sub': 'alice'}, groups=['engineering'])}", cfg)
    assert p == Principal("dev-assistant", "alice", ("group:engineering",))
    assert p.sets() == [["agent:dev-assistant", "*"], ["user:alice", "group:engineering", "*"]]


def test_nested_act_chain_uses_the_current_actor(cfg, claims_token):
    chain = {"sub": "alice", "act": {"sub": "upstream-service"}}  # prior actors nest inside; only the outer one counts
    assert authenticate(f"Bearer {claims_token(act=chain)}", cfg).user == "alice"


def test_on_behalf_of_is_accepted_and_act_wins(cfg, claims_token):
    assert authenticate(f"Bearer {claims_token(on_behalf_of='bob')}", cfg).user == "bob"
    assert authenticate(f"Bearer {claims_token(on_behalf_of='bob', act={'sub': 'alice'})}", cfg).user == "alice"


# Identity spoofing

@pytest.mark.parametrize("claim", [["user:alice"], ["agent:sec-assistant"], ['owner:["dev-assistant", null]'], ["*"]])
def test_group_claims_cannot_name_other_principals(cfg, claims_token, claim):
    """An IdP group named like a grant (`user:alice`) stays a group, so it can't stand in for that principal."""
    p = authenticate(f"Bearer {claims_token(groups=claim)}", cfg)
    assert p.groups == (f"group:{claim[0]}",)
    assert all(not g.startswith(("user:", "agent:", "owner:")) and g != "*" for s in p.sets() for g in s[:-1][1:])


SPOOF = {"X-User": "alice", "X-User-Id": "alice", "X-Forwarded-User": "alice", "X-Agent-Id": "sec-assistant",
         "X-Consumer-Username": "sec-assistant", "X-Authenticated-Userid": "alice", "X-Groups": "security,finance",
         "X-Forwarded-Groups": "security", "X-Remote-User": "sec-assistant", "X-On-Behalf-Of": "alice"}


@pytest.fixture
def client(cfg):
    with TestClient(build_app(cfg)) as c:
        yield c


def test_identity_headers_alone_never_authenticate(client):
    for path in ("/cx/v1/spaces", "/cx/v1/capabilities", "/cx/v1/memories"):
        r = client.get(path, headers=SPOOF)
        assert r.status_code == 401 and r.json()["error"]["code"] == "unauthenticated"
    assert client.post("/cx/v1/search", json={"query": "budget"}, headers=SPOOF).status_code == 401
    assert client.post("/a2a", json={"jsonrpc": "2.0", "id": 1, "method": "message/send"},
                       headers=SPOOF).status_code == 401


def test_identity_headers_never_change_the_token_identity(client, auth):
    plain = client.get("/cx/v1/spaces", headers=auth("random-bot")).json()["spaces"]
    spoofed = client.get("/cx/v1/spaces", headers={**SPOOF, **auth("random-bot")}).json()["spaces"]
    assert [s["space_id"] for s in spoofed] == [s["space_id"] for s in plain] == ["company"]
    found = client.post("/cx/v1/search", json={"query": "leaked deploy token"},
                        headers={**SPOOF, **auth("dev-assistant", groups=["engineering"])}).json()["results"]
    assert "security-incident-review" not in {r["document_id"] for r in found}


async def test_mcp_ignores_identity_headers(server_url, auth):  # noqa: F811
    init = {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
        "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}}}
    async with httpx.AsyncClient() as http:  # rejected at the HTTP layer before any MCP session starts
        r = await http.post(server_url, json=init, headers={**SPOOF, "Accept": "application/json, text/event-stream"})
    assert r.status_code == 401 and r.headers["www-authenticate"].startswith("Bearer resource_metadata=")
    async with mcp(server_url, {**SPOOF, **auth("random-bot")}) as c:
        spaces = (await c.call_tool("list_spaces", {})).structured_content["spaces"]
        assert [s["space_id"] for s in spaces] == ["company"]


def test_issued_tokens_are_short_and_opaque(cfg, token):
    secret = token("dev-assistant", groups=["engineering"])
    assert secret.startswith("cx_") and len(secret) == 35 and "." not in secret
    p = authenticate(f"Bearer {secret}", cfg)
    assert (p.agent, p.user, p.groups) == ("dev-assistant", None, ("group:engineering",))
    assert secret != token("dev-assistant", groups=["engineering"])


def test_issued_tokens_are_stored_only_as_a_hash(cfg, token):
    secret = token("dev-assistant")
    registry = (Path(cfg.jwks).parent / "tokens.json").read_text()
    assert secret not in registry and hashlib.sha256(secret.encode()).hexdigest() in registry


def test_issued_tokens_carry_the_user_and_scopes(cfg, token):
    p = authenticate(f"Bearer {token('dev-assistant', act='alice', scopes=['cx:search', 'other'])}", cfg)
    assert (p.agent, p.user, p.scopes) == ("dev-assistant", "alice", ("cx:search",))


def test_issued_tokens_are_refused_when_unknown_expired_revoked_or_for_another_audience(cfg, token):
    from contextgw.guardrails import identity
    assert "unknown token" in rejected(cfg, "cx_" + "A" * 32)
    assert "expired" in rejected(cfg, token("dev-assistant", ttl=-5))
    assert "audience" in rejected(cfg, token("dev-assistant", aud="someone-else"))
    secret = token("dev-assistant")
    authenticate(f"Bearer {secret}", cfg)
    digest = hashlib.sha256(secret.encode()).hexdigest()
    [jti] = [j for j, e in identity.tokens(Path(cfg.jwks).parent).items() if e.get("hash") == digest]
    identity.revoke(Path(cfg.jwks).parent, jti)
    assert "revoked" in rejected(cfg, secret)


def test_the_console_reads_a_tokens_identity_from_the_registry(cfg, token):
    from contextgw.guardrails import identity
    claims = identity.claims_of(token("dev-assistant", groups=["engineering"], act="alice"), cfg)
    assert (claims["sub"], claims["groups"], claims["act"]) == ("dev-assistant", ["engineering"], {"sub": "alice"})
    assert claims["jti"] and claims["exp"] > time.time()


def test_a_signed_jwt_can_still_be_issued_and_is_checked_as_before(cfg, token):
    signed_token = token("dev-assistant", groups=["engineering"], signed=True)
    assert signed_token.count(".") == 2 and not signed_token.startswith("cx_")
    assert authenticate(f"Bearer {signed_token}", cfg).groups == ("group:engineering",)


def test_a_token_records_when_and_from_where_it_was_last_used(cfg, token):
    from contextgw.guardrails import identity
    secret = token("dev-assistant")
    assert all(e["last_used_at"] is None for e in identity.tokens(Path(cfg.jwks).parent).values())
    authenticate(f"Bearer {secret}", cfg, "10.0.0.7")
    [entry] = [e for e in identity.tokens(Path(cfg.jwks).parent).values() if e.get("hash")]
    assert entry["last_used_from"] == "10.0.0.7" and abs(entry["last_used_at"] - time.time()) < 5
    authenticate(f"Bearer {secret}", cfg, "10.0.0.8")  # a new address is noted at once
    [again] = [e for e in identity.tokens(Path(cfg.jwks).parent).values() if e.get("hash")]
    assert again["last_used_from"] == "10.0.0.8"


def test_a_token_carries_its_id_and_own_rate_limit(cfg, token):
    p = authenticate(f"Bearer {token('dev-assistant', rate=2)}", cfg)
    assert p.token and p.rate == 2
    assert authenticate(f"Bearer {token('dev-assistant')}", cfg).rate is None


def test_a_token_is_limited_by_its_own_rate_or_the_gateways(cfg):
    from contextgw.guardrails.request import RateLimiter
    limiter = RateLimiter(token_per_minute=3)
    for _ in range(3):
        limiter.check("bot", None, "t1")
    with pytest.raises(ContextgwError) as e:
        limiter.check("bot", None, "t1")
    assert e.value.code == "rate_limited" and "this token" in e.value.message and e.value.headers["Retry-After"]
    limiter.check("bot", None, "t2")  # another token of the same agent is not throttled
    limiter.check("bot", None, "t3", rate=1)
    with pytest.raises(ContextgwError):
        limiter.check("bot", None, "t3", rate=1)  # its own limit wins over the gateway's


@pytest.fixture
def pg_dsn():
    """A throwaway schema on the PostgreSQL the tests are pointed at, for the token registry alone."""
    if not reachable(DSN, 5432):
        pytest.skip("needs PostgreSQL: set DB_DSN")
    name = f"contextgw_tokens_{uuid4().hex[:12]}"
    admin = engine(DSN)
    with admin.begin() as conn:
        conn.exec_driver_sql(f'CREATE SCHEMA "{name}"')
    dsn = f"{DSN}{'&' if '?' in DSN else '?'}options=-csearch_path%3D{name}"
    yield dsn
    if used := ENGINES.pop(dsn, None):
        used.dispose()
    with admin.begin() as conn:
        conn.exec_driver_sql(f'DROP SCHEMA "{name}" CASCADE')


@pytest.fixture(params=["file", "postgres"])
def registry_cfg(request, cfg):
    if request.param == "file":
        return cfg
    return replace(cfg, token_registry="postgres", dsn=request.getfixturevalue("pg_dsn"))


def test_a_registry_issues_authenticates_and_revokes(registry_cfg):
    from contextgw.guardrails import identity
    cfg, reg = registry_cfg, identity.registry(registry_cfg)
    secret, jti = identity.issue(Path(cfg.jwks).parent, "dev-assistant", groups=["engineering"], aud=cfg.audience,
                                 iss=cfg.issuer, reg=reg)
    assert authenticate(f"Bearer {secret}", cfg, "10.0.0.7").token == jti
    assert identity.tokens(reg)[jti]["last_used_from"] == "10.0.0.7"
    assert identity.revoke(reg, jti)["revoked_at"] and "revoked" in rejected(cfg, secret)
    assert identity.revoke(reg, "no-such-token") is None


def test_tokens_issued_before_the_registry_moved_to_postgres_still_work(cfg, token, pg_dsn):
    from contextgw.guardrails import identity
    secret = token("dev-assistant", groups=["engineering"])  # recorded in tokens.json
    moved = replace(cfg, token_registry="postgres", dsn=pg_dsn)
    assert authenticate(f"Bearer {secret}", moved).agent == "dev-assistant"
    assert len(identity.tokens(identity.registry(moved))) == 1


def test_the_old_default_issuer_name_is_still_accepted(cfg, claims_token):
    from contextgw.core.config import OLD_ISSUER
    assert cfg.issuer != OLD_ISSUER
    assert authenticate(f"Bearer {claims_token(iss=OLD_ISSUER)}", cfg).agent == "dev-assistant"


def test_an_issued_token_under_the_old_default_issuer_name_is_still_accepted(cfg, token):
    from contextgw.core.config import OLD_ISSUER
    assert authenticate(f"Bearer {token('dev-assistant', iss=OLD_ISSUER)}", cfg).agent == "dev-assistant"
