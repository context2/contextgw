# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The console's playground: search as any agent."""

import time

from pydantic import Field, PositiveInt

from contextgw.api.v1 import schemas as rq
from contextgw.core.model import ContextgwError, Principal
from contextgw.extensions import console_insights
from contextgw.guardrails import identity
from contextgw.services.context import Context, operation

NAME = r"^[A-Za-z0-9._@-]{1,128}$"  # an agent, a user or a group


class Persona(rq.Request):
    agent: str | None = Field(None, pattern=NAME)  # run as this agent; none runs as the signed-in admin
    user: str | None = Field(None, pattern=NAME)  # and for this user


class PlaygroundSearch(Persona):
    query: rq.Query
    spaces: list[str] | None = None
    top_k: PositiveInt = Field(10, le=50)


def _console():
    from contextgw.extensions import console  # imported late: the console mounts this module
    return console


def _card(who: Principal, own: bool) -> dict:
    """Who a run is for, as the console shows it."""
    return {"agent": who.agent, "user": who.user, "groups": list(who.groups), "scopes": list(who.scopes),
            "admin": identity.is_admin(who), "self": own}


def _persona(ctx: Context, p: Principal, req: Persona) -> tuple[Principal, dict]:
    """Who the run is for: the signed-in admin, or an agent with the groups and permissions its newest token carries."""
    if not req.agent:
        who = Principal(p.agent, req.user or p.user, p.groups, p.scopes, role=p.role, org=p.org, kind=p.kind)
    else:
        console = _console()
        tokens = sorted(console._working(ctx, req.agent, p), key=lambda e: e.get("issued_at", 0), reverse=True)
        grants = tuple(dict.fromkeys(identity._grant(g) for g in console._agent_groups(ctx, req.agent, p)))
        who = Principal(req.agent, req.user, grants, tuple(tokens[0].get("scopes", ())) if tokens else (),
                        role=tokens[0].get("role") if tokens else None, org=tokens[0].get("org") if tokens else p.org)
    return who, _card(who, not req.agent)


def _allowed(who: Principal, operation_name: str) -> None:
    if not identity.permits(who, operation_name):
        raise ContextgwError("forbidden", f"{who.agent}'s token scopes do not allow {operation_name}")


@operation(rq.Empty)
def console_playground(ctx: Context, p, req) -> dict:
    """What the playground can run as: the agents with working tokens."""
    ctx.require(p, "agents:impersonate")
    console = _console()
    agents: dict[str, set[str]] = {}
    for entry in console._all_working(ctx, p):
        agents.setdefault(entry.get("subject") or entry.get("agent"), set()).update(entry.get("groups", []))
    for space in ctx.spaces_of(p).values():
        for grant in [*space.read, *space.write]:
            if grant.startswith("agent:"):
                agents.setdefault(grant[6:], set())
    return {"agents": [{"agent": a, "groups": sorted(g)} for a, g in sorted(agents.items()) if a]}


@operation(PlaygroundSearch)
def console_playground_search(ctx: Context, p, req: PlaygroundSearch) -> dict:
    """Search as an agent, exactly as it would: its groups, its scopes, the guardrails of each space."""
    ctx.require(p, "agents:impersonate")
    who, persona = _persona(ctx, p, req)
    _allowed(who, "search")
    started = time.perf_counter()
    out = ctx._search(who, rq.SearchRequest(query=req.query, spaces=req.spaces, top_k=req.top_k))
    ms = round((time.perf_counter() - started) * 1000)
    return {**out, "as": persona, "ms": ms,
            "insights": console_insights.insights(ctx, who, req.query, out["results"], req.spaces)}
