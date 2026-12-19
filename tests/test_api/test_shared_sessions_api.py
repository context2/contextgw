# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Shared sessions over REST and MCP: the same operations, with the same isolation."""
import json

import pytest
from fastmcp.exceptions import ToolError

from .test_mcp import mcp, server_url  # noqa: F401

TOOLS = {"session_start", "session_post", "session_read", "session_list", "session_end"}


def test_a_session_over_rest(client, auth):
    coder, reviewer = auth("coder", act="alice"), auth("reviewer", act="alice")
    stranger, bob = auth("planner", act="alice"), auth("coder", act="bob")
    made = client.post("/cx/v1/shared-sessions", json={"title": "login bug", "agents": ["reviewer"]}, headers=coder)
    assert made.status_code == 201
    sid = made.json()["session_id"]
    posted = client.post(f"/cx/v1/shared-sessions/{sid}/notes", json={"content": "token refresh is broken"},
                         headers=coder)
    assert posted.status_code == 201 and posted.json()["note_id"].startswith(sid)
    seen = client.get(f"/cx/v1/shared-sessions/{sid}", headers=reviewer).json()
    assert [r["content"] for r in seen["results"]] == ["token refresh is broken"]
    assert client.get(f"/cx/v1/shared-sessions/{sid}", params={"since": "2999-01-01T00:00:00Z"},
                      headers=reviewer).json()["results"] == []
    assert client.get("/cx/v1/shared-sessions", headers=reviewer).json()["sessions"][0]["notes"] == 1
    for headers in (stranger, bob):
        assert client.get(f"/cx/v1/shared-sessions/{sid}", headers=headers).status_code == 404
        assert client.delete(f"/cx/v1/shared-sessions/{sid}", headers=headers).status_code == 404
        assert client.get("/cx/v1/shared-sessions", headers=headers).json()["sessions"] == []
    assert client.delete(f"/cx/v1/shared-sessions/{sid}", headers=reviewer).json()["ended"] is True
    assert client.get(f"/cx/v1/shared-sessions/{sid}", headers=coder).status_code == 404


def test_rest_refuses_a_token_without_a_user_and_a_bad_note(client, auth):
    assert client.post("/cx/v1/shared-sessions", json={}, headers=auth("coder")).status_code == 403
    coder = auth("coder", act="alice")
    sid = client.post("/cx/v1/shared-sessions", json={}, headers=coder).json()["session_id"]
    assert client.post(f"/cx/v1/shared-sessions/{sid}/notes", json={"content": ""}, headers=coder).status_code == 400
    assert client.post("/cx/v1/shared-sessions", json={"ttl_hours": 9999}, headers=coder).status_code == 400


def test_the_routes_need_a_token(client):
    assert client.get("/cx/v1/shared-sessions").status_code == 401


async def test_agents_share_a_session_over_mcp(server_url, auth):  # noqa: F811
    async with mcp(server_url, auth("coder", act="alice")) as coder:
        assert {t.name for t in await coder.list_tools()} >= TOOLS
        started = await coder.call_tool("session_start", {"title": "login bug", "agents": ["reviewer"]})
        sid = started.structured_content["session_id"]
        await coder.call_tool("session_post", {"session_id": sid, "content": "token refresh is broken"})
    async with mcp(server_url, auth("reviewer", act="alice")) as reviewer:
        notes = (await reviewer.call_tool("session_read", {"session_id": sid})).structured_content["results"]
        listed = (await reviewer.call_tool("session_list", {})).structured_content["sessions"]
        tools = {t.name: t for t in await reviewer.list_tools()}
    assert [n["content"] for n in notes] == ["token refresh is broken"] and listed[0]["session_id"] == sid
    assert tools["session_read"].annotations.read_only_hint is True
    assert tools["session_end"].annotations.destructive_hint is True
    async with mcp(server_url, auth("planner", act="alice")) as planner:
        with pytest.raises(ToolError) as e:
            await planner.call_tool("session_read", {"session_id": sid})
    assert json.loads(str(e.value))["error"]["code"] == "not_found"
