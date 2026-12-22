# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
from dataclasses import replace

from fastapi.testclient import TestClient

from contextgw.gateway.main import build_app

DOCS = ("/cx/v1/openapi.json", "/cx/v1/docs")
DISCOVERY = ("/.well-known/context-provider", "/.well-known/agent-card.json")


def test_a_plain_install_serves_its_docs_and_discovery(client):
    for path in (*DOCS, *DISCOVERY):
        assert client.get(path).status_code == 200, path
    assert "resource_documentation" in client.get("/.well-known/oauth-protected-resource").json()


def test_a_deployment_can_turn_both_off_and_everything_else_still_works(cfg):
    with TestClient(build_app(replace(cfg, expose_docs=False, expose_discovery=False))) as c:
        for path in (*DOCS, *DISCOVERY):
            assert c.get(path).status_code == 404, path
        assert c.get("/cx/v1/health/ready").status_code == 200
        assert "resource_documentation" not in c.get("/.well-known/oauth-protected-resource").json()
        assert c.get("/.well-known/jwks.json").status_code == 200  # what a token's reader needs stays


def test_capabilities_do_not_point_at_what_is_off(cfg):
    from contextgw.db.crud import open_store
    from contextgw.services.context import Context
    ctx = Context(replace(cfg, expose_docs=False, expose_discovery=False), open_store(cfg))
    endpoints = ctx.describe()["endpoints"]
    assert set(endpoints) == {"rest", "mcp", "a2a", "resource_metadata"}
    kept = Context(cfg, open_store(cfg)).describe()["endpoints"]
    assert {"openapi", "agent_card", "discovery"} <= set(kept)


def test_the_settings_come_from_the_expose_section(tmp_path):
    from contextgw.core import config
    values = tmp_path / "values.yaml"
    values.write_text("expose: {docs: false, discovery: false}\n")
    loaded = config.load(values)
    assert loaded.expose_docs is False and loaded.expose_discovery is False
