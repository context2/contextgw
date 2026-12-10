# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Open standards on the wire: RFC 9457 problem details, RFC 6750 and RFC 9728 bearer challenges and resource metadata,
RFC 9110 Retry-After, OpenID Connect Discovery and RFC 8414, Standard Webhooks, JSON-RPC 2.0 and W3C Trace Context."""
import base64
import hashlib
import hmac
import time
from dataclasses import replace
from http import HTTPStatus

import jwt
import pytest
from fastapi.testclient import TestClient
from joserfc.jwk import RSAKey

from contextgw.core.model import ContextgwError
from contextgw.gateway.main import build_app
from contextgw.guardrails import identity
from contextgw.guardrails.request import verify_webhook

PROBLEM = {"type", "title", "status", "detail", "code", "request_id", "error"}


@pytest.fixture
def client(cfg):
    with TestClient(build_app(cfg)) as c:
        yield c


# RFC 9457 problem details

@pytest.mark.parametrize("method,path,body,status,code", [
    ("post", "/cx/v1/search", {"query": "budget", "spaces": ["finance"]}, 403, "forbidden"),
    ("get", "/cx/v1/documents/nope", None, 404, "not_found"),
    ("post", "/cx/v1/search", {"top_k": 3}, 400, "invalid_request"),
])
def test_errors_are_problem_details(client, auth, method, path, body, status, code):
    r = getattr(client, method)(path, headers=auth("random-bot"), **({"json": body} if body else {}))
    assert r.status_code == status and r.headers["content-type"] == "application/problem+json"
    p = r.json()
    assert set(p) >= PROBLEM and p["status"] == status and p["code"] == code
    assert p["type"] == "about:blank" and p["title"] == HTTPStatus(status).phrase
    assert p["detail"] == p["error"]["message"]
    assert p["error"] == {"code": code, "message": p["detail"], "request_id": p["request_id"]}  # the earlier shape


# RFC 6750 challenges and RFC 9728 metadata

def test_rest_401_carries_a_bearer_challenge(client):
    r = client.get("/cx/v1/spaces")
    assert r.status_code == 401
    assert r.headers["www-authenticate"] == \
        'Bearer resource_metadata="http://testserver/.well-known/oauth-protected-resource"'
    r = client.get("/cx/v1/spaces", headers={"Authorization": "Bearer junk"})
    assert r.headers["www-authenticate"].endswith(', error="invalid_token"')


def test_protected_resource_metadata(client, cfg):
    meta = client.get("/.well-known/oauth-protected-resource").json()
    assert meta == {"resource": "http://testserver", "authorization_servers": [cfg.issuer],
                    "bearer_methods_supported": ["header"], "resource_name": "Context Gateway",
                    "resource_documentation": "http://testserver/cx/v1/docs"}
    assert client.get("/.well-known/oauth-protected-resource/mcp").json()["resource"] == "http://testserver/mcp"


def test_resource_can_be_pinned_behind_a_proxy(cfg):
    with TestClient(build_app(replace(cfg, resource="https://contextgw.example.com"))) as c:
        assert c.get("/.well-known/oauth-protected-resource/mcp").json()["resource"] == "https://contextgw.example.com/mcp"


def test_capabilities_advertise_every_endpoint(client, auth):
    caps = client.get("/cx/v1/capabilities", headers=auth("random-bot")).json()
    assert "spec_version" not in caps
    for name, path in caps["endpoints"].items():
        if name in ("rest", "mcp", "a2a"):
            continue
        assert client.get(path).status_code == 200, name


# RFC 9110 Retry-After

def test_rate_limited_responses_say_when_to_retry(cfg, auth):
    with TestClient(build_app(replace(cfg, rate_per_minute=1))) as c:
        headers = auth("random-bot")
        assert c.get("/cx/v1/spaces", headers=headers).status_code == 200
        r = c.get("/cx/v1/spaces", headers=headers)
    assert r.status_code == 429 and 1 <= int(r.headers["retry-after"]) <= 60


# OpenID Connect Discovery and RFC 8414

@pytest.fixture
def issuer(stub):
    key = RSAKey.generate_key(2048, {"kid": "k1", "use": "sig", "alg": "RS256"})
    stub.routes["/jwks"] = (200, {}, {"keys": [key.as_dict(private=False)]})
    identity.metadata.cache_clear()
    yield stub, key
    identity.metadata.cache_clear()


def token_for(key, cfg, iss):
    now = int(time.time())
    return jwt.encode({"sub": "agent", "aud": cfg.audience, "iss": iss, "exp": now + 60},
                      key.as_pem(private=True), "RS256", headers={"kid": "k1"})


def test_keys_are_discovered_with_openid_connect(cfg, issuer):
    stub, key = issuer
    stub.routes["/.well-known/openid-configuration"] = (200, {}, {"issuer": stub.url, "jwks_uri": f"{stub.url}/jwks"})
    oidc = replace(cfg, issuer=stub.url, jwks="auto")
    assert identity.authenticate(f"Bearer {token_for(key, cfg, stub.url)}", oidc).agent == "agent"


def test_keys_are_discovered_with_rfc8414(cfg, issuer):
    stub, key = issuer
    iss = f"{stub.url}/tenant1"
    stub.routes["/.well-known/oauth-authorization-server/tenant1"] = (200, {}, {"issuer": iss,
                                                                              "jwks_uri": f"{stub.url}/jwks"})
    oauth = replace(cfg, issuer=iss, jwks="auto")
    assert identity.authenticate(f"Bearer {token_for(key, cfg, iss)}", oauth).agent == "agent"


def test_discovery_must_name_the_same_issuer(cfg, issuer):
    stub, key = issuer
    stub.routes["/.well-known/openid-configuration"] = (200, {}, {"issuer": "https://evil.example",
                                                                 "jwks_uri": f"{stub.url}/jwks"})
    with pytest.raises(ContextgwError) as e:
        identity.authenticate(f"Bearer {token_for(key, cfg, stub.url)}", replace(cfg, issuer=stub.url, jwks="auto"))
    assert e.value.code == "unauthenticated"


# Standard Webhooks

def standard_signature(secret: bytes, msg_id: str, stamp: int, body: bytes) -> str:
    return "v1," + base64.b64encode(hmac.new(secret, f"{msg_id}.{stamp}.".encode() + body, hashlib.sha256)
                                    .digest()).decode()


def test_standard_webhooks_signatures():
    raw = b"super-secret-key-bytes"
    secret, body, now = "whsec_" + base64.b64encode(raw).decode(), b'{"event":"page.updated"}', int(time.time())
    good = {"webhook-id": "msg_1", "webhook-timestamp": str(now),
            "webhook-signature": f"v1,bm9wZQ== {standard_signature(raw, 'msg_1', now, body)}"}  # rotated: any matches
    assert verify_webhook(secret, body, good)
    assert not verify_webhook(secret, body + b" ", good)
    assert not verify_webhook(secret, body, {**good, "webhook-id": "msg_2"})
    assert not verify_webhook(secret, body, {**good, "webhook-timestamp": str(now - 3600)})  # a replay
    assert not verify_webhook(None, body, good)
    plain = {"webhook-id": "m", "webhook-timestamp": str(now),
             "webhook-signature": standard_signature(b"plain", "m", now, body)}
    assert verify_webhook("plain", body, plain)


def test_github_signatures_still_work():
    body = b"{}"
    sig = "sha256=" + hmac.new(b"s3cret", body, hashlib.sha256).hexdigest()
    assert verify_webhook("s3cret", body, {"X-Hub-Signature-256": sig})
    assert not verify_webhook("s3cret", body, {"X-Hub-Signature-256": sig[:-1] + "0"})


def test_webhook_route_accepts_standard_webhooks(cfg):
    now, body = int(time.time()), b"{}"
    headers = {"webhook-id": "m1", "webhook-timestamp": str(now),
               "webhook-signature": standard_signature(b"k", "m1", now, body)}
    with TestClient(build_app(replace(cfg, webhook_secret="k"))) as c:
        assert c.post("/cx/v1/hooks/engineering", content=body, headers=headers).status_code == 202
        assert c.post("/cx/v1/hooks/engineering", content=body, headers={**headers, "webhook-id": "x"}).status_code \
            == 401


# JSON-RPC 2.0 (A2A)

@pytest.mark.parametrize("body,code", [
    (b"{not json", -32700), (b"[]", -32600), (b'{"id": 1, "method": "message/send"}', -32600),
    (b'{"jsonrpc": "2.0", "id": 1}', -32600), (b'{"jsonrpc": "2.0", "id": {"x": 1}, "method": "message/send"}', -32600),
    (b'{"jsonrpc": "2.0", "id": 1, "method": "message/send", "params": [1]}', -32600),
    (b'{"jsonrpc": "2.0", "id": 1, "method": "tasks/cancel"}', -32601),
])
def test_a2a_json_rpc_errors(client, auth, body, code):
    r = client.post("/a2a", content=body, headers={**auth("random-bot"), "Content-Type": "application/json"})
    assert r.status_code == 200 and r.json()["jsonrpc"] == "2.0" and r.json()["error"]["code"] == code


def test_a2a_notifications_get_no_reply(client, auth):
    note = {"jsonrpc": "2.0", "method": "message/send", "params": {"message": {"parts": []}}}
    assert client.post("/a2a", json=note, headers=auth("random-bot")).status_code == 204


# W3C Trace Context

def test_spans_join_the_callers_trace(cfg, auth):
    pytest.importorskip("opentelemetry.sdk")
    from opentelemetry import trace
    from opentelemetry.sdk.trace import TracerProvider
    from opentelemetry.sdk.trace.export import SimpleSpanProcessor
    from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

    exporter = InMemorySpanExporter()
    provider = trace.get_tracer_provider()
    if not isinstance(provider, TracerProvider):
        provider = TracerProvider()
        trace.set_tracer_provider(provider)
    provider.add_span_processor(SimpleSpanProcessor(exporter))
    trace_id, parent = "4bf92f3577b34da6a3ce929d0e0e4736", "00f067aa0ba902b7"
    with TestClient(build_app(cfg)) as c:
        c.get("/cx/v1/spaces", headers={**auth("random-bot"), "traceparent": f"00-{trace_id}-{parent}-01"})
    span = next(s for s in exporter.get_finished_spans() if s.name == "contextgw.list_spaces")
    assert format(span.context.trace_id, "032x") == trace_id and format(span.parent.span_id, "016x") == parent
