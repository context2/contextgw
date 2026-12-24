# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""MCP binding over real Streamable HTTP, exactly as a gateway would call it."""
import json
import socket
import threading
import time
from contextlib import contextmanager
from dataclasses import replace

import pytest
import uvicorn
from fastmcp import Client
from fastmcp.client.transports import StreamableHttpTransport
from fastmcp.exceptions import ToolError

from contextgw.gateway.main import build_app

READ = {"ask", "capabilities", "list_spaces", "search", "fetch_document", "get_related", "graph", "remember",
        "recall", "forget"}
WRITE = {"ingest", "delete_document"}
ADMIN = {"test_source", "create_space", "connect_source", "disconnect_source", "list_sources", "sync_space",
         "update_source"}


@contextmanager
def serving(cfg):
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(build_app(cfg), port=port, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    while not server.started:
        time.sleep(0.02)
    yield f"http://127.0.0.1:{port}/mcp"
    server.should_exit = True
    thread.join(5)


@pytest.fixture
def server_url(cfg):
    with serving(cfg) as url:
        yield url


def mcp(url, headers):
    return Client(StreamableHttpTransport(url, headers=headers))


async def test_tools_are_listed_with_read_only_hints(server_url, auth):
    async with mcp(server_url, auth("ops-bot", role="admin")) as c:
        tools = {t.name: t for t in await c.list_tools()}
    assert set(tools) >= READ | WRITE | ADMIN
    assert tools["search"].annotations.read_only_hint is True


async def test_each_caller_is_offered_only_the_tools_they_can_use(server_url, auth):
    async with mcp(server_url, auth("random-bot")) as c:
        reader = {t.name for t in await c.list_tools()}
    async with mcp(server_url, auth("dev-assistant", groups=["engineering"])) as c:
        writer = {t.name for t in await c.list_tools()}
    assert reader >= READ and not reader & (WRITE | ADMIN)
    assert writer >= READ | WRITE and not writer & ADMIN


async def test_ask_returns_cited_context_and_sources(server_url, auth):
    async with mcp(server_url, auth("dev-assistant", groups=["engineering"])) as c:
        body = (await c.call_tool("ask", {"question": "roll back a deployment"})).structured_content
    assert "service-deployment" in {s["document_id"] for s in body["sources"]} and body["context"]


async def test_search_over_mcp_matches_rest_semantics(server_url, auth):
    async with mcp(server_url, auth("dev-assistant", groups=["engineering"])) as c:
        res = await c.call_tool("search", {"query": "roll back a deployment", "top_k": 3})
    body = res.structured_content
    assert body["results"][0]["document_id"] == "service-deployment" and len(body["results"]) <= 3


async def test_isolation_holds_over_mcp(server_url, auth):
    async with mcp(server_url, auth("random-bot")) as c:
        spaces = (await c.call_tool("list_spaces", {})).structured_content["spaces"]
        assert [s["space_id"] for s in spaces] == ["company"]
        with pytest.raises(ToolError) as e:
            await c.call_tool("search", {"query": "budget", "spaces": ["finance"]})
    assert json.loads(str(e.value))["error"]["code"] == "forbidden"


def test_missing_token_is_rejected_over_mcp(server_url):
    """MCP authorization: HTTP 401 with a Bearer challenge naming the RFC 9728 resource metadata."""
    import httpx
    init = {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
        "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}}}
    for headers in ({}, {"Authorization": "Bearer not-a-jwt"}):
        r = httpx.post(server_url, json=init, headers={"Accept": "application/json, text/event-stream", **headers})
        assert r.status_code == 401 and r.headers["content-type"] == "application/problem+json"
        assert r.json()["code"] == "unauthenticated"
        base = server_url.removesuffix("/mcp")
        expected = f'Bearer resource_metadata="{base}/.well-known/oauth-protected-resource/mcp"'
        assert r.headers["www-authenticate"] == expected + (', error="invalid_token"' if headers else "")
        meta = httpx.get(f"{base}/.well-known/oauth-protected-resource/mcp").json()
        assert meta["resource"] == server_url and meta["authorization_servers"] == [base]  # the gateway is its own


def test_the_challenge_uses_the_public_address_not_the_proxy_request(monkeypatch):
    """Behind a TLS proxy the request URL says http; the challenge must carry the configured https address."""
    from starlette.requests import Request

    from contextgw.api import openapi
    from contextgw.core.model import ContextgwError

    monkeypatch.setitem(openapi.PUBLIC, "resource", "https://gw.example.com")
    request = Request({"type": "http", "method": "POST", "path": "/mcp", "headers": [], "query_string": b"",
                       "scheme": "http", "server": ("gw.example.com", 80)})
    answer = openapi.problem(request, ContextgwError("unauthenticated", "sign in"))
    assert answer.headers["www-authenticate"] == (
        'Bearer resource_metadata="https://gw.example.com/.well-known/oauth-protected-resource/mcp"')


async def test_documents_are_mcp_resources(server_url, auth):
    async with mcp(server_url, auth("dev-assistant", groups=["engineering"])) as c:
        templates = [t.uriTemplate for t in await c.list_resource_templates()]
        doc = (await c.read_resource("cx://engineering/service-deployment"))[0].text
        with pytest.raises(Exception, match="not_found"):
            await c.read_resource("cx://company/service-deployment")
    assert set(templates) == {"cx://{space_id}/{document_id*}", "skill://{org}/{name}/{path*}"} and "Rollback" in doc


async def test_resources_respect_permissions(server_url, auth):
    async with mcp(server_url, auth("random-bot")) as c:
        with pytest.raises(Exception, match="not_found"):
            await c.read_resource("cx://engineering/service-deployment")


async def test_cited_answer_prompt(server_url, auth):
    async with mcp(server_url, auth("dev-assistant", groups=["engineering"])) as c:
        prompt = await c.get_prompt("cited_answer", {"question": "how do I roll back?"})
    text = prompt.messages[0].content.text
    assert "[1] Deploying a service" in text and text.endswith("Question: how do I roll back?")


async def test_memory_over_mcp_is_per_user(server_url, auth):
    async with mcp(server_url, auth("dev-assistant", act="alice")) as c:
        await c.call_tool("remember", {"messages": "I am on the payments team"})
        mine = (await c.call_tool("recall", {"query": "payments"})).structured_content["results"]
    async with mcp(server_url, auth("dev-assistant", act="bob")) as c:
        theirs = (await c.call_tool("recall", {})).structured_content["results"]
    assert [r["content"] for r in mine] == ["I am on the payments team"] and theirs == []


async def test_sources_are_connected_over_mcp_by_admins_only(server_url, auth):
    folder = {"type": "files", "path": "examples/knowledge/company"}
    async with mcp(server_url, auth("dev-assistant", groups=["engineering"])) as c:
        with pytest.raises(ToolError) as e:
            await c.call_tool("connect_source", {"space_id": "engineering", "source": folder})
    assert json.loads(str(e.value))["error"]["code"] == "forbidden"
    async with mcp(server_url, auth("ops-bot", role="admin")) as c:
        made = await c.call_tool("create_space", {"space_id": "notes", "name": "Notes", "read": ["*"],
                                                  "sources": [folder]})
        assert made.structured_content["created"] is True
        listed = await c.call_tool("list_sources", {"space_id": "notes"})
        assert [s["type"] for s in listed.structured_content["sources"]] == ["files"]
        assert (await c.call_tool("sync_space", {"space_id": "notes"})).structured_content["accepted"] is True
        gone = await c.call_tool("disconnect_source", {"space_id": "notes", "name": "files"})
        assert gone.structured_content["connected"] is False


async def test_a_slow_tool_gives_a_timeout_error_instead_of_hanging(cfg, auth, monkeypatch):
    from contextgw.services.context import Context
    monkeypatch.setattr(Context, "_search", lambda *a, **k: time.sleep(3))
    with serving(replace(cfg, mcp_tool_timeout=1)) as url:
        async with mcp(url, auth("dev-assistant", groups=["engineering"])) as c:
            started = time.monotonic()
            with pytest.raises(ToolError, match="took longer"):
                await c.call_tool("search", {"query": "roll back a deployment"})
            assert time.monotonic() - started < 2.5


async def test_no_tool_advertises_roles_or_gateway_internals(server_url, auth):
    async with mcp(server_url, auth("ops-bot", role="admin")) as c:
        tools = await c.list_tools()
    text = json.dumps([t.model_dump(mode="json") for t in tools])
    for word in ("role:", "<sub>", "values.yaml", "control plane", "provider", "connector_forms", "·"):
        assert word not in text, word
    read = next(t for t in tools if t.name == "create_space").inputSchema["properties"]["read"]["description"]
    assert '"*" for everyone' in read


async def test_space_tools_run_under_the_tool_deadline(cfg, auth, monkeypatch):
    from contextgw.extensions import console_spaces
    monkeypatch.setattr(console_spaces, "console_list_sources", lambda *a, **k: time.sleep(3))
    with serving(replace(cfg, mcp_tool_timeout=1)) as url:
        async with mcp(url, auth("ops-bot", role="admin")) as c:
            with pytest.raises(ToolError, match="took longer"):
                await c.call_tool("list_sources", {"space_id": "engineering"})
