# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Skills over MCP: what an agent lists, searches, loads and mirrors, exactly as a gateway would serve it."""
import io
import json
import zipfile

import httpx
import pytest
from fastmcp.exceptions import ResourceError, ToolError
from mcp.shared.exceptions import MCPError

from contextgw.core.model import Principal
from contextgw.extensions import skills
from contextgw.guardrails.identity import permits

from ..skills_support import b64, skill_md
from .test_mcp import mcp, serving

ADMIN = Principal("ops-bot", role="admin")
REFUSED = (MCPError, ResourceError)
TOOLS = {"list_skills", "search_skills", "get_skill", "read_skill_file", "sync_skills"}


@pytest.fixture
def server_url(cfg, ctx):
    skills.console_skills_create(ctx, ADMIN, {"name": "pdf-forms", "files": [
        {"path": "SKILL.md", "data": b64(skill_md())}, {"path": "scripts/fill.py", "data": b64("print(1)\n")},
        {"path": "assets/logo.bin", "data": b64(b"\xff\xfe\x00")}], "read": ["*"]})
    skills.console_skills_create(ctx, ADMIN, {"name": "payroll", "read": ["agent:payroll-bot"], "skill_md": skill_md(
        "payroll", "Run the payroll. Use when finance asks for a pay run.", "# Payroll\n\nCheck the totals.\n")})
    with serving(cfg) as url:
        yield url


def code(e) -> str:
    return json.loads(str(e.value))["error"]["code"]


async def test_list_returns_names_and_descriptions_only(server_url, auth):
    async with mcp(server_url, auth("reader-bot")) as c:
        body = (await c.call_tool("list_skills", {})).structured_content
    [row] = body["skills"]
    assert row["name"] == "pdf-forms" and row["description"].startswith("Fill PDF forms") and row["latest"] == 1
    assert "instructions" not in row and "files" not in row and body["next_cursor"] is None
    async with mcp(server_url, auth("payroll-bot")) as c:
        assert [s["name"] for s in (await c.call_tool("list_skills", {})).structured_content["skills"]] == [
            "payroll", "pdf-forms"]
        page = (await c.call_tool("list_skills", {"limit": 1})).structured_content
        assert page["next_cursor"] == "payroll"
        rest = (await c.call_tool("list_skills", {"cursor": page["next_cursor"]})).structured_content
    assert [s["name"] for s in rest["skills"]] == ["pdf-forms"]


async def test_search_respects_grants(server_url, auth):
    async with mcp(server_url, auth("reader-bot")) as c:
        none = (await c.call_tool("search_skills", {"query": "payroll totals"})).structured_content["skills"]
        found = (await c.call_tool("search_skills", {"query": "fill pdf forms"})).structured_content["skills"]
    assert [s["name"] for s in found] == ["pdf-forms"] and found[0]["score"] > 0
    assert "payroll" not in [s["name"] for s in none]
    async with mcp(server_url, auth("payroll-bot")) as c:
        mine = (await c.call_tool("search_skills", {"query": "payroll totals"})).structured_content["skills"]
    assert mine[0]["name"] == "payroll"


async def test_get_skill_latest_and_version(server_url, auth):
    async with mcp(server_url, auth("reader-bot")) as c:
        got = (await c.call_tool("get_skill", {"name": "pdf-forms"})).structured_content
        same = (await c.call_tool("get_skill", {"name": "pdf-forms", "version": 1})).structured_content
        with pytest.raises(ToolError) as e:
            await c.call_tool("get_skill", {"name": "payroll"})  # not allowed: the same answer as a missing one
        with pytest.raises(ToolError) as gone:
            await c.call_tool("get_skill", {"name": "nothing"})
    assert got["instructions"].startswith("# PDF forms") and got["version"] == 1 and got["digest"].startswith("sha256:")
    assert {f["path"] for f in got["files"]} == {"SKILL.md", "scripts/fill.py", "assets/logo.bin"}
    assert got["files"][0]["uri"].startswith("skill://") and got["scan"]["verdict"] in ("pass", "warn")
    assert got["_meta"]["contextgw"]["digest"] == got["digest"] and same["digest"] == got["digest"]
    assert "findings" not in got["scan"] and "notice" not in got
    assert code(e) == code(gone) == "not_found" and "you may load" in json.loads(str(e.value))["error"]["message"]


async def test_quarantined_never_served(server_url, ctx, auth, cfg, monkeypatch):
    real = skills.check

    def judge(ctx, org, name, files, header, previous):
        found = real(ctx, org, name, files, header, previous)
        bad = any(b"BLOCKME" in f.data for f in files)
        return {**found, "verdict": "block" if bad else found["verdict"], "findings": [{"rule": "SK-X"}] * bad}
    monkeypatch.setattr(skills, "check", judge)
    out = skills.console_skills_publish(ctx, ADMIN, {"name": "pdf-forms", "skill_md": skill_md(body="BLOCKME\n")})
    assert out["state"] == "quarantined" and out["verdict"] == "block"
    first = skills.console_skills_create(ctx, ADMIN, {"name": "evil", "skill_md": skill_md("evil", body="BLOCKME")})
    assert first["state"] == "quarantined"
    async with mcp(server_url, auth("reader-bot")) as c:
        served = (await c.call_tool("get_skill", {"name": "pdf-forms"})).structured_content
        with pytest.raises(ToolError) as e:
            await c.call_tool("get_skill", {"name": "pdf-forms", "version": 2})
        with pytest.raises(ToolError) as nothing:
            await c.call_tool("get_skill", {"name": "evil"})
        with pytest.raises(ToolError) as file:
            await c.call_tool("read_skill_file", {"name": "evil", "path": "SKILL.md", "version": 1})
        names = [s["name"] for s in (await c.call_tool("list_skills", {})).structured_content["skills"]]
        with pytest.raises(REFUSED):
            await c.read_resource(f"skill://{cfg.default_org}/evil/SKILL.md")
    assert served["version"] == 1 and code(e) == code(nothing) == code(file) == "forbidden"
    assert "blocked by a security check" in json.loads(str(e.value))["error"]["message"] and "evil" not in names
    assert skills.console_skills_get(ctx, ADMIN, {"name": "evil"})["versions"][0]["state"] == "quarantined"
    assert "BLOCKME" in skills.console_skills_file(ctx, ADMIN, {"name": "evil", "version": 1, "path": "SKILL.md"})[
        "content"]


async def test_a_warned_version_carries_a_notice(server_url, ctx, auth, monkeypatch):
    real = skills.check
    monkeypatch.setattr(skills, "check", lambda *a: {**real(*a), "verdict": "warn", "counts": {"medium": 1}})
    skills.console_skills_publish(ctx, ADMIN, {"name": "pdf-forms", "skill_md": skill_md(body="# Warn\n")})
    async with mcp(server_url, auth("reader-bot")) as c:
        got = (await c.call_tool("get_skill", {"name": "pdf-forms"})).structured_content
    assert got["notice"] == "This skill has open security warnings." and got["scan"]["counts"] == {"medium": 1}


async def test_read_skill_file_text_and_base64(server_url, auth):
    async with mcp(server_url, auth("reader-bot")) as c:
        text = (await c.call_tool("read_skill_file", {"name": "pdf-forms", "path": "scripts/fill.py"})
                ).structured_content
        blob = (await c.call_tool("read_skill_file", {"name": "pdf-forms", "path": "assets/logo.bin"})
                ).structured_content
        with pytest.raises(ToolError) as e:
            await c.call_tool("read_skill_file", {"name": "pdf-forms", "path": "../etc/passwd"})
    assert text["content"] == "print(1)\n" and text["encoding"] == "utf-8" and text["digest"].startswith("sha256:")
    assert blob["encoding"] == "base64" and blob["content"] == b64(b"\xff\xfe\x00") and blob["size"] == 3
    assert code(e) == "not_found"


async def test_resource_uri_reads_file(server_url, auth, cfg):
    async with mcp(server_url, auth("reader-bot")) as c:
        one = await c.read_resource(f"skill://{cfg.default_org}/pdf-forms/SKILL.md")
        index = json.loads((await c.read_resource("skill://index"))[0].text)
        with pytest.raises(REFUSED):
            await c.read_resource(f"skill://{cfg.default_org}/payroll/SKILL.md")
        with pytest.raises(REFUSED):
            await c.read_resource("skill://another-org/pdf-forms/SKILL.md")
    assert "# PDF forms" in one[0].text
    assert {f["uri"].rsplit("/", 1)[-1] for f in index} >= {"SKILL.md", "fill.py"}
    assert all(f["digest"].startswith("sha256:") and f["size"] > 0 for f in index)
    assert not any("/payroll/" in f["uri"] for f in index)


async def test_use_skill_prompt(server_url, auth):
    async with mcp(server_url, auth("reader-bot")) as c:
        prompt = await c.get_prompt("use_skill", {"name": "pdf-forms"})
    text = prompt.messages[0].content.text
    assert text.startswith("Follow this skill.") and "Fill each field" in text and "scripts/fill.py" in text


async def test_sync_bundle_and_lock(server_url, auth):
    async with mcp(server_url, auth("reader-bot")) as c:
        out = (await c.call_tool("sync_skills", {})).structured_content
    assert list(out["lock"]["skills"]) == ["pdf-forms"] and out["lock"]["version"] == 1 and out["expires_at"]
    base = server_url.removesuffix("/mcp")
    headers = {} if "t=" in out["download_url"] else auth("reader-bot")
    got = httpx.get(base + out["download_url"], headers=headers)
    assert got.status_code == 200 and got.headers["content-type"] == "application/zip"
    z = zipfile.ZipFile(io.BytesIO(got.content))
    lock = json.loads(z.read("skills-lock.json"))
    assert lock["skills"]["pdf-forms"]["digest"] == out["lock"]["skills"]["pdf-forms"]["digest"]
    assert z.read("pdf-forms/scripts/fill.py") == b"print(1)\n"
    assert not any(n.startswith("payroll") for n in z.namelist())
    assert httpx.get(f"{base}/cx/v1/skills/bundle").status_code == 401
    forged = httpx.get(f"{base}/cx/v1/skills/bundle?t=abc.def")
    assert forged.status_code == 401
    mine = httpx.get(f"{base}/cx/v1/skills/bundle?names=payroll", headers=auth("payroll-bot"))
    assert "payroll/SKILL.md" in zipfile.ZipFile(io.BytesIO(mine.content)).namelist()


def test_scope_cx_read_allows_skills():
    read, search, write = (Principal("x", scopes=(s,)) for s in ("cx:read", "cx:search", "cx:write"))
    for op in ("skills_list", "skills_search", "skills_get", "skills_read_file", "skills_sync", "skills_bundle"):
        assert permits(read, op)
    assert permits(search, "skills_list") and permits(search, "skills_search") and not permits(search, "skills_get")
    assert not permits(write, "skills_get") and permits(Principal("x"), "skills_get")


async def test_tool_descriptions_follow_rules(server_url, auth):
    async with mcp(server_url, auth("reader-bot")) as c:
        tools = {t.name: t for t in await c.list_tools()}
    assert set(tools) >= TOOLS
    for name in TOOLS:
        text = tools[name].description
        assert text.startswith("Use") and "returns" in text, name  # when to use it, and what comes back
        assert tools[name].annotations.read_only_hint is True and "·" not in text
    assert "get_skill" in tools["list_skills"].description and "get_skill" in tools["search_skills"].description
    assert "read_skill_file" in tools["get_skill"].description
