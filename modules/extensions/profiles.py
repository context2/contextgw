# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Agent profiles: the instructions, skills and spaces an organization gives one kind of agent, served over MCP."""
import time
from typing import Annotated

from fastapi import APIRouter
from fastapi.responses import PlainTextResponse
from pydantic import AfterValidator, Field

from contextgw.api.v1 import schemas as rq
from contextgw.core.model import ContextgwError, Principal
from contextgw.extensions import skills
from contextgw.extensions.skills_formats import NAME
from contextgw.guardrails.identity import is_admin
from contextgw.providers.users import table
from contextgw.services.context import Context, operation

TABLE = "profiles"  # one row per profile, keyed `<organization>:<name>`
DEFAULT = "default"  # the profile an agent gets when no profile names it
HISTORY = 20  # the older versions of a profile that stay on record
GREETING_CHARS = 6000  # the most characters of a profile's instructions an agent is greeted with
READ_ONLY = {"readOnlyHint": True, "idempotentHint": True, "openWorldHint": False}


def _name(value: str) -> str:
    if not NAME.match(value):
        raise ValueError("a profile name uses lower case letters, digits and single hyphens, up to 64 characters")
    return value


ProfileName = Annotated[str, AfterValidator(_name)]
Names = Annotated[list[Annotated[str, Field(min_length=1, max_length=128)]], Field(max_length=100)]


class ProfileIn(rq.Request):
    description: str = Field("", max_length=300)
    instructions: str = Field("", max_length=20000)  # the text an AGENTS.md holds
    skills: Names = []  # the skills the profile may load; none means every skill its agent may read
    spaces: Names = []  # the spaces the profile points the agent at, as a hint: grants still decide
    agents: Names = []  # the agents that get this profile


class Ref(rq.Request):
    name: ProfileName


class Save(ProfileIn):
    name: ProfileName


class Wanted(rq.Request):
    name: ProfileName | None = None


def _org(ctx: Context, p: Principal) -> str:
    return ctx.tenancy.org_of(p)


def _key(org: str, name: str) -> str:
    return f"{org}:{name}"


def _all(ctx: Context, org: str) -> list[dict]:
    prefix = f"{org}:"
    rows = [v for k, v in table(ctx.cfg, TABLE).all().items() if k.startswith(prefix) and isinstance(v, dict)]
    return sorted(rows, key=lambda r: r["name"])


def _one(ctx: Context, org: str, name: str) -> dict | None:
    row = table(ctx.cfg, TABLE).get(_key(org, name))
    return row if isinstance(row, dict) else None


def profile_for(ctx: Context, p: Principal) -> dict | None:
    """The profile that names this agent, else the default one; none when the organization has no profiles."""
    rows = _all(ctx, _org(ctx, p))
    mine = [r for r in rows if p.agent in r.get("agents", ())]
    return mine[0] if mine else next((r for r in rows if r["name"] == DEFAULT), None)


def allowed_skills(ctx: Context, p: Principal) -> set[str] | None:
    """The skill names the caller's profile limits it to; none when the profile lists none, or there is none."""
    found = profile_for(ctx, p)
    return set(found["skills"]) if found and found.get("skills") else None


def _view(row: dict, full: bool = True) -> dict:
    out = {"name": row["name"], "description": row["description"], "version": row["version"],
           "skills": row["skills"], "spaces": row["spaces"], "agents": row["agents"],
           "updated_at": row.get("updated_at"), "updated_by": row.get("updated_by")}
    return {**out, "instructions": row["instructions"]} if full else out


def _document(row: dict) -> str:
    """The profile as an AGENTS.md: its instructions, then the skills it may load."""
    text = row["instructions"].strip()
    if row["skills"]:
        text += "\n\n## Skills\n\n" + "\n".join(f"- {s}" for s in row["skills"])
    return text + "\n"


def _save(ctx: Context, p: Principal, org: str, req: Save) -> dict:
    old = _one(ctx, org, req.name)
    if old is None and len(_all(ctx, org)) >= 50:
        raise ContextgwError("invalid_request", "An organization holds up to 50 profiles.")
    row = {"org": org, **req.model_dump(), "version": (old["version"] + 1) if old else 1,
           "updated_at": int(time.time()), "updated_by": p.user or p.agent,
           "history": ([{k: old[k] for k in ("version", "instructions", "skills", "spaces", "agents", "updated_at",
                                              "updated_by")}] + old.get("history", []))[:HISTORY] if old else []}
    table(ctx.cfg, TABLE).put(_key(org, req.name), row)
    return row


# The console

@operation(rq.Empty, audit=False)
def console_profiles_list(ctx: Context, p, req) -> dict:
    ctx.require(p, "me:view")
    return {"profiles": [_view(r, False) for r in _all(ctx, _org(ctx, p))]}


@operation(Ref, audit=False)
def console_profiles_get(ctx: Context, p, req: Ref) -> dict:
    ctx.require(p, "me:view")
    row = _one(ctx, _org(ctx, p), req.name)
    if row is None:
        raise ContextgwError("not_found", f"No profile named {req.name}.")
    return {**_view(row), "history": row.get("history", [])}


@operation(Save)
def console_profiles_save(ctx: Context, p, req: Save) -> dict:
    ctx.require_admin(p)
    return _view(_save(ctx, p, _org(ctx, p), req))


@operation(Ref)
def console_profiles_delete(ctx: Context, p, req: Ref) -> dict:
    ctx.require_admin(p)
    if table(ctx.cfg, TABLE).take(_key(_org(ctx, p), req.name)) is None:
        raise ContextgwError("not_found", f"No profile named {req.name}.")
    return {"name": req.name, "deleted": True}


# What an agent reads

@operation(Wanted, audit=False)
def profile_get(ctx: Context, p, req: Wanted) -> dict:
    """The caller's own profile; an admin may ask for another by name. The skills are the ones it may load now."""
    org = _org(ctx, p)
    row = _one(ctx, org, req.name) if req.name and is_admin(p) else profile_for(ctx, p)
    if row is None:
        raise ContextgwError("not_found", "No profile applies to you.")
    mine = {s["name"] for s in skills.readable_skills(ctx, p) if s.get("latest")}
    loadable = [s for s in row["skills"] if s in mine] if row["skills"] else sorted(mine)
    return {**_view(row), "skills": loadable, "agents_md": _document({**row, "skills": loadable})}


def greeting(ctx: Context, p: Principal, req: dict) -> dict:
    """What a connecting agent is told of its profile; nothing when it has none."""
    row = profile_for(ctx, p)
    if row is None:
        return {"text": ""}
    text = row["instructions"].strip()[:GREETING_CHARS]
    head = f"Your profile is {row['name']} (version {row['version']}). Call `get_profile` for its full instructions."
    return {"text": "\n\n".join(x for x in (head, text) if x)}


def mcp_tools(tool, call, mcp, ctx: Context) -> None:
    """The `get_profile` tool, the profile's AGENTS.md as a resource, and the profile in the greeting."""
    import anyio
    from fastmcp.exceptions import ResourceError, ToolError
    from fastmcp.resources import TextResource
    from fastmcp.server.middleware import Middleware

    class Greeting(Middleware):
        """Adds the caller's profile to the greeting, and lists its AGENTS.md among the resources."""

        async def greet(self, result):
            if result is None or isinstance(result, dict):
                return result
            try:
                text = (await anyio.to_thread.run_sync(call, greeting))["text"]
            except (ToolError, RuntimeError):  # no caller: the greeting stays as it is
                return result
            return result.model_copy(update={"instructions": f"{text}\n\n{result.instructions}"}) if text else result

        async def on_initialize(self, context, call_next):
            return await self.greet(await call_next(context))

        async def on_discover(self, context, call_next):
            return await self.greet(await call_next(context))

        async def on_list_resources(self, context, call_next):
            listed = list(await call_next(context))
            try:
                found = (await anyio.to_thread.run_sync(call, profile_get))
            except (ToolError, RuntimeError):
                return listed
            return listed + [TextResource(uri=f"profile://{found['name']}/AGENTS.md", name="AGENTS.md",
                                          description=found["description"] or "Your agent profile",
                                          mime_type="text/markdown", text=found["agents_md"])]

    mcp.add_middleware(Greeting())

    @tool(annotations=READ_ONLY, description=(
        "Call first in a session: returns your profile, the organization's standing instructions for you, as "
        "AGENTS.md text, with the skills you may load and the spaces to use. Follow it for the whole task."))
    def get_profile(name: Annotated[str | None, Field(description="An admin may ask for another profile")] = None
                    ) -> dict:
        return call(profile_get, name=name)

    @mcp.resource("profile://{name}/AGENTS.md", mime_type="text/markdown")
    def profile_document(name: str) -> str:
        """A profile as an AGENTS.md file: your own, or any one if you are an admin."""
        return call(profile_get, ResourceError, name=name)["agents_md"]


# Routes

def mount(app, ctx: Context, P) -> None:
    api = APIRouter(prefix="/cx/v1/admin/console")

    @api.get("/profiles")
    def list_all(p: P):
        return console_profiles_list(ctx, p, {})

    @api.get("/profiles/{name}")
    def one(p: P, name: str):
        return console_profiles_get(ctx, p, {"name": name})

    @api.put("/profiles/{name}")
    def save(p: P, name: str, req: ProfileIn):
        return console_profiles_save(ctx, p, {"name": name, **req.model_dump()})

    @api.delete("/profiles/{name}")
    def remove(p: P, name: str):
        return console_profiles_delete(ctx, p, {"name": name})

    @api.get("/profiles/{name}/AGENTS.md")
    def document(p: P, name: str):
        return PlainTextResponse(_document(console_profiles_get(ctx, p, {"name": name})), media_type="text/markdown")

    app.include_router(api)


def purge_org(ctx: Context, org_id: str) -> int:
    """An organization is deleted: its profiles go."""
    gone = [r["name"] for r in _all(ctx, org_id)]
    for name in gone:
        table(ctx.cfg, TABLE).take(_key(org_id, name))
    return len(gone)

