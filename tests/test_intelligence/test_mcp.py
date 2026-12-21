# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The intelligence tools over real MCP: offered only when it is on, and only within what the caller may use."""

from tests.test_api.test_mcp import mcp, serving

TOOLS = {"discover", "recommend", "check_evidence", "assess_risk", "expand_query", "next_step", "check_action"}


async def test_the_tools_are_offered_only_when_intelligence_is_on(cfg, icfg, auth):
    with serving(cfg) as off, serving(icfg) as on:
        async with mcp(off, auth("dev-assistant", groups=["engineering"])) as c:
            assert not TOOLS & {t.name for t in await c.list_tools()}
        async with mcp(on, auth("dev-assistant", groups=["engineering"])) as c:
            tools = {t.name: t for t in await c.list_tools()}
    assert set(tools) >= TOOLS and all(tools[n].annotations.read_only_hint for n in TOOLS)
    for name in TOOLS:  # when to use it, then what it returns or calls next
        assert tools[name].description.startswith("Use ") and "\n" not in tools[name].description.strip()


async def test_discover_recommend_and_evidence_work_over_mcp(icfg, auth):
    with serving(icfg) as url:
        async with mcp(url, auth("dev-assistant", groups=["engineering"])) as c:
            found = (await c.call_tool("discover", {"query": "roll back a deployment in production"})
                     ).structured_content
            picked = (await c.call_tool("recommend", {"task": "find passages about deployment"})).structured_content
            checked = (await c.call_tool("check_evidence", {"question": "roll back a deployment",
                                                            "document_ids": ["service-deployment"]})
                       ).structured_content
    assert found["routing"]["selected"] == "engineering" and found["results"]
    assert picked["selected"] in {"search", "ask", "fetch_document", "discover", "graph"}
    assert checked["result"]["recommended_action"] in {"answer", "abstain", "request_clarification"}


async def test_tools_a_caller_cannot_use_are_never_recommended(icfg, auth):
    with serving(icfg) as url:
        async with mcp(url, auth("random-bot")) as c:
            got = (await c.call_tool("recommend", {"task": "add this document to a space: ingest it"})
                   ).structured_content
    assert "ingest" not in {x["id"] for x in got["candidates"]}
