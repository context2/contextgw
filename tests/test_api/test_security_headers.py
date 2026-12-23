# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
from fastapi import FastAPI, Response
from fastapi.testclient import TestClient

from contextgw.extensions.console import CONSOLE_CSP, SecurityHeaders


def client() -> TestClient:
    app = FastAPI()

    @app.get("/console/page")
    def page():
        return Response("<html></html>", media_type="text/html")

    @app.get("/cx/v1/data")
    def data():
        return Response("{}", media_type="application/json", headers={"Referrer-Policy": "same-origin"})

    app.add_middleware(SecurityHeaders)
    return TestClient(app)


def test_every_response_gets_the_safe_defaults():
    r = client().get("/cx/v1/data")
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "DENY"
    assert "content-security-policy" not in r.headers


def test_a_header_the_route_set_is_kept():
    assert client().get("/cx/v1/data").headers["referrer-policy"] == "same-origin"


def test_the_console_pages_carry_a_content_security_policy():
    r = client().get("/console/page")
    assert r.headers["content-security-policy"] == CONSOLE_CSP
    assert "frame-ancestors 'none'" in CONSOLE_CSP and "script-src 'self'" in CONSOLE_CSP


def test_the_console_isolates_itself_from_other_origins():
    r = client().get("/console/page")
    assert r.headers["cross-origin-opener-policy"] == "same-origin"
    assert r.headers["cross-origin-resource-policy"] == "same-origin"
    assert "cross-origin-opener-policy" not in client().get("/cx/v1/data").headers


def test_strict_transport_security_only_where_the_request_came_over_https():
    assert "strict-transport-security" not in client().get("/cx/v1/data").headers
    secure = client().get("/cx/v1/data", headers={"X-Forwarded-Proto": "https"})
    assert secure.headers["strict-transport-security"].startswith("max-age=")


def test_connect_src_has_the_issuer_when_sso_is_set(cfg):
    from dataclasses import replace

    from contextgw.extensions.console import console_csp
    with_sso = console_csp(replace(cfg, sso={"issuer": "https://thunder.example.com/oauth2", "client_id": "c"}))
    assert "connect-src 'self' https://thunder.example.com;" in with_sso and "frame-ancestors 'none'" in with_sso
    assert console_csp(replace(cfg, sso=None)) == CONSOLE_CSP
    assert console_csp(replace(cfg, sso={"issuer": "javascript:alert(1)"})) == CONSOLE_CSP
