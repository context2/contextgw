# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Agent profiles: what an organization tells one kind of agent, kept to its skills and served over MCP."""
import pytest
from fastmcp.exceptions import ToolError

from contextgw.core.model import ContextgwError, Principal
from contextgw.extensions import profiles, skills

from ..skills_support import skill_md
from .test_mcp import mcp, serving

ADMIN = Principal("ops-bot", role="admin")
MEMBER = Principal("reader-bot")


def profile(name="support", **fields):
    return {"name": name, "instructions": "Be brief.\nCite sources.", "description": "For support agents", **fields}


@pytest.fixture
def server_url(cfg, ctx):
    for name in ("pdf-forms", "payroll"):
        skills.console_skills_create(ctx, ADMIN, {"name": name, "read": ["*"], "skill_md": skill_md(
            name, f"Use when asked about {name}.", f"# {name}\n\nDo it.\n")})
    profiles.console_profiles_save(ctx, ADMIN, profile(agents=["reader-bot"], skills=["pdf-forms"], spaces=["docs"]))
    profiles.console_profiles_save(ctx, ADMIN, profile("default", instructions="House rules."))
    with serving(cfg) as url:
        yield url


def test_only_an_admin_saves_a_profile(ctx):
    with pytest.raises(ContextgwError) as e:
        profiles.console_profiles_save(ctx, MEMBER, profile())
    assert e.value.code == "forbidden"


def test_saving_again_keeps_the_old_version_on_record(ctx):
    profiles.console_profiles_save(ctx, ADMIN, profile())
    again = profiles.console_profiles_save(ctx, ADMIN, profile(instructions="Be thorough."))
    assert again["version"] == 2
    held = profiles.console_profiles_get(ctx, ADMIN, {"name": "support"})
    assert [h["version"] for h in held["history"]] == [1] and held["history"][0]["instructions"].startswith("Be brief")


def test_a_profile_is_deleted_once(ctx):
    profiles.console_profiles_save(ctx, ADMIN, profile())
    assert profiles.console_profiles_delete(ctx, ADMIN, {"name": "support"})["deleted"] is True
    with pytest.raises(ContextgwError) as e:
        profiles.console_profiles_delete(ctx, ADMIN, {"name": "support"})
    assert e.value.code == "not_found"


def test_a_bad_name_is_refused(ctx):
    with pytest.raises(ContextgwError):
        profiles.console_profiles_save(ctx, ADMIN, profile("Not Valid"))


async def test_an_agent_gets_the_profile_that_names_it(server_url, auth):
    async with mcp(server_url, auth("reader-bot")) as c:
        body = (await c.call_tool("get_profile", {})).structured_content
    assert body["name"] == "support" and body["skills"] == ["pdf-forms"] and body["spaces"] == ["docs"]
    assert body["agents_md"].startswith("Be brief.") and "- pdf-forms" in body["agents_md"]


async def test_any_other_agent_gets_the_default_profile(server_url, auth):
    async with mcp(server_url, auth("random-bot")) as c:
        body = (await c.call_tool("get_profile", {})).structured_content
    assert body["name"] == "default" and sorted(body["skills"]) == ["payroll", "pdf-forms"]


async def test_the_greeting_carries_the_profile(server_url, auth):
    async with mcp(server_url, auth("reader-bot")) as c:
        text = c.initialize_result.instructions
    assert "Your profile is support" in text and "Be brief." in text


async def test_a_profile_keeps_an_agent_to_its_skills(server_url, auth):
    async with mcp(server_url, auth("reader-bot")) as c:
        listed = (await c.call_tool("list_skills", {})).structured_content["skills"]
        with pytest.raises(ToolError):
            await c.call_tool("get_skill", {"name": "payroll"})
    assert [s["name"] for s in listed] == ["pdf-forms"]


async def test_the_profile_is_an_agents_md_resource(server_url, auth):
    async with mcp(server_url, auth("reader-bot")) as c:
        uris = {str(r.uri) for r in await c.list_resources()}
        text = (await c.read_resource("profile://support/AGENTS.md"))[0].text
    assert "profile://support/AGENTS.md" in uris and text.startswith("Be brief.")


async def test_an_agent_cannot_read_another_profile(server_url, auth):
    async with mcp(server_url, auth("reader-bot")) as c:
        body = (await c.call_tool("get_profile", {"name": "default"})).structured_content
    assert body["name"] == "support"
