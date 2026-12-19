# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Virtual MCP servers: /mcp/<name> offers a bundle's tools and spaces only, and never more than the caller may read."""
import json
from dataclasses import replace

import httpx
import pytest
from fastmcp.exceptions import ToolError

from contextgw.core import config
from contextgw.extensions import virtual_servers

from .test_mcp import READ, mcp, serving

BUNDLE = {"runbooks": {"description": "Runbooks for on-call engineers.", "spaces": ["engineering"],
                       "tools": ["ask", "search", "fetch_document", "list_spaces"]},
          "everyone": {"spaces": ["company", "engineering"]}}


@pytest.fixture
def base(cfg):
    with serving(replace(cfg, mcp_servers=virtual_servers.check(BUNDLE))) as url:
        yield url


def test_a_bundle_is_checked_when_the_configuration_loads(tmp_path):
    (tmp_path / "values.yaml").write_text("mcp_servers:\n  docs: {spaces: [company]}\n")
    cfg = config.load(tmp_path / "values.yaml")
    assert cfg.mcp_servers == {"docs": {"description": "", "spaces": ["company"], "tools": list(virtual_servers.TOOLS)}}
    (tmp_path / "none.yaml").write_text("limits: {max_top_k: 5}\n")
    assert config.load(tmp_path / "none.yaml").mcp_servers == {}


@pytest.mark.parametrize("servers, message", [
    ({"Bad Name": {"spaces": ["a"]}}, "must be lowercase letters"),
    ({"a": {"spaces": ["a"], "colour": "red"}}, "takes only"),
    ({"a": {}}, "must list at least one space"),
    ({"a": {"spaces": []}}, "must list at least one space"),
    ({"a": {"spaces": ["x"], "tools": ["ingest"]}}, "must be a non-empty list of"),
    ({"a": {"spaces": ["x"], "tools": ["query_table"]}}, "must be a non-empty list of"),
    ({"a": {"spaces": ["x"], "tools": []}}, "must be a non-empty list of"),
    (["docs"], "must map a server name"),
])
def test_a_bundle_that_could_widen_access_or_is_malformed_is_refused(servers, message):
    with pytest.raises(ValueError, match=message):
        virtual_servers.check(servers)


async def test_a_bundle_offers_only_its_tools(base, auth):
    async with mcp(f"{base}/runbooks", auth("ops-bot", role="admin")) as c:
        offered = {t.name for t in await c.list_tools()}
    assert offered == {"ask", "search", "fetch_document", "list_spaces"}


async def test_a_bundle_never_offers_writes_memory_tables_or_admin_tools(base, auth):
    async with mcp(f"{base}/everyone", auth("ops-bot", role="admin")) as c:
        offered = {t.name for t in await c.list_tools()}
    assert offered == set(virtual_servers.TOOLS) and not offered & set(virtual_servers.LEFT_OUT)


async def test_a_bundle_sees_only_its_spaces(base, auth):
    async with mcp(f"{base}/runbooks", auth("dev-assistant", groups=["engineering"])) as c:
        spaces = (await c.call_tool("list_spaces", {})).structured_content["spaces"]
        found = (await c.call_tool("search", {"query": "roll back a deployment"})).structured_content["results"]
        ask = (await c.call_tool("ask", {"question": "roll back a deployment"})).structured_content
    assert [s["space_id"] for s in spaces] == ["engineering"]
    assert found and {r["space_id"] for r in found} == {"engineering"} and ask["sources"]


async def test_the_main_server_is_unchanged(base, auth):
    async with mcp(base, auth("dev-assistant", groups=["engineering"])) as c:
        spaces = {s["space_id"] for s in (await c.call_tool("list_spaces", {})).structured_content["spaces"]}
        tools = {t.name for t in await c.list_tools()}
    assert spaces == {"engineering", "company"} and tools >= READ | {"ingest"}


async def test_a_space_outside_the_bundle_is_refused_even_when_the_caller_may_read_it(base, auth):
    async with mcp(f"{base}/runbooks", auth("dev-assistant", groups=["engineering"])) as c:
        with pytest.raises(ToolError) as e:
            await c.call_tool("search", {"query": "onboarding", "spaces": ["company"]})
        with pytest.raises(ToolError) as gone:
            await c.call_tool("fetch_document", {"document_id": "onboarding"})
    assert json.loads(str(e.value))["error"]["code"] == "forbidden"
    assert json.loads(str(gone.value))["error"]["code"] == "not_found"


async def test_a_bundle_never_widens_what_the_caller_may_read(base, auth):
    async with mcp(f"{base}/everyone", auth("random-bot")) as c:
        spaces = (await c.call_tool("list_spaces", {})).structured_content["spaces"]
        with pytest.raises(ToolError) as e:
            await c.call_tool("search", {"query": "deployment", "spaces": ["engineering"]})
    assert [s["space_id"] for s in spaces] == ["company"]
    assert json.loads(str(e.value))["error"]["code"] == "forbidden"


async def test_documents_outside_the_bundle_are_not_mcp_resources(base, auth):
    async with mcp(f"{base}/runbooks", auth("dev-assistant", groups=["engineering"])) as c:
        assert "Rollback" in (await c.read_resource("cx://engineering/service-deployment"))[0].text
        with pytest.raises(Exception, match="not_found"):
            await c.read_resource("cx://company/onboarding")


def test_a_bundle_needs_a_token_like_the_main_server(base):
    init = {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
        "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}}}
    for headers in ({}, {"Authorization": "Bearer not-a-jwt"}):
        r = httpx.post(f"{base}/runbooks", json=init, headers={"Accept": "application/json, text/event-stream",
                                                               **headers})
        assert r.status_code == 401 and r.json()["code"] == "unauthenticated"


def test_an_unknown_bundle_is_not_found(base, token):
    r = httpx.post(f"{base}/nothing", json={}, headers={"Authorization": f"Bearer {token('ops-bot', role='admin')}"})
    assert r.status_code == 404


async def test_a_tool_a_bundle_does_not_offer_cannot_be_called(base, auth):
    async with mcp(f"{base}/runbooks", auth("ops-bot", role="admin")) as c:
        for name, args in (("ingest", {"space_id": "engineering", "document_id": "x", "content": "y"}),
                           ("remember", {"messages": "I like tests"}), ("graph", {})):
            with pytest.raises(ToolError):
                await c.call_tool(name, args)


async def test_a_bundle_says_what_it_covers(base, auth):
    async with mcp(f"{base}/runbooks", auth("ops-bot", role="admin")) as c:
        instructions = c.instructions
    assert "Runbooks for on-call engineers." in instructions and "engineering" in instructions
