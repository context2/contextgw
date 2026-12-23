# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The console's playground: search or ask as any agent, on any model the language model provider offers."""

import json
import time
from typing import Annotated, Literal

import httpx
from pydantic import BaseModel, Field, PositiveInt, StringConstraints

from contextgw.api.v1 import schemas as rq
from contextgw.core.model import ContextgwError, Principal
from contextgw.extensions import console_members, console_models
from contextgw.guardrails import identity, output
from contextgw.providers.resilience import CircuitOpen, request
from contextgw.services.context import Context, operation

NAME = r"^[A-Za-z0-9._@-]{1,128}$"  # an agent, a user or a group
Model = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


class Persona(rq.Request):
    agent: str | None = Field(None, pattern=NAME)  # run as this agent; none runs as the signed-in admin
    user: str | None = Field(None, pattern=NAME)  # and for this user


class PlaygroundSearch(Persona):
    query: rq.Query
    spaces: list[str] | None = None
    mode: Literal["keyword", "vector", "hybrid"] | None = None
    top_k: PositiveInt = Field(10, le=50)


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    content: Annotated[str, StringConstraints(min_length=1, max_length=20_000)]


class PlaygroundAsk(Persona):
    messages: list[Turn] = Field(min_length=1, max_length=40)
    # each is set on the Models page; a request may override it for one question
    system: str | None = Field(None, max_length=4000)
    model: Model | None = None  # none uses llm.model
    temperature: float | None = Field(None, ge=0, le=2)
    max_tokens: PositiveInt | None = Field(None, le=8192)
    knowledge: bool | None = None  # add context from the spaces the persona may read
    memory: bool | None = None  # and the persona's memories
    spaces: list[str] | None = None
    top_k: PositiveInt | None = Field(None, le=20)


def _console():
    from contextgw.extensions import console  # imported late: the console mounts this module
    return console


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
    return who, {"agent": who.agent, "user": who.user, "groups": list(who.groups), "scopes": list(who.scopes),
                 "admin": identity.is_admin(who), "self": not req.agent}


def _allowed(who: Principal, operation_name: str) -> None:
    if not identity.permits(who, operation_name):
        raise ContextgwError("forbidden", f"{who.agent}'s token scopes do not allow {operation_name}")


@operation(rq.Empty)
def console_playground(ctx: Context, p, req) -> dict:
    """What the playground can run as, and on: the agents with working tokens, and the language model provider."""
    ctx.require(p, "agents:impersonate")
    console = _console()
    agents: dict[str, set[str]] = {}
    for entry in console._all_working(ctx, p):
        agents.setdefault(entry.get("subject") or entry.get("agent"), set()).update(entry.get("groups", []))
    for space in ctx.spaces_of(p).values():
        for grant in [*space.read, *space.write]:
            if grant.startswith("agent:"):
                agents.setdefault(grant[6:], set())
    models, error = [], None
    if ctx.cfg.llm_upstream and not console_members.tenant_caller(ctx, p):
        try:
            headers = {"Authorization": f"Bearer {ctx.cfg.llm_api_key}"} if ctx.cfg.llm_api_key else {}
            listed = request("GET", f"{ctx.cfg.llm_upstream.rstrip('/')}/models", headers=headers, timeout=10,
                             attempts=1).json()
            models = sorted({m["id"] for m in listed.get("data", []) if isinstance(m, dict) and m.get("id")})
        except (httpx.HTTPError, CircuitOpen, ValueError, AttributeError) as e:
            error = f"the provider's model list could not be read ({type(e).__name__})"
    if console_members.tenant_caller(ctx, p):
        return {"agents": [{"agent": a, "groups": sorted(g)} for a, g in sorted(agents.items()) if a],
                "defaults": {}, "llm": {"configured": False, "model": None, "models": [], "error": None}}
    return {"agents": [{"agent": a, "groups": sorted(g)} for a, g in sorted(agents.items()) if a],
            "defaults": console_models.playground(ctx),
            "llm": {"configured": bool(ctx.cfg.llm_upstream), "model": ctx.cfg.llm_model, "models": models,
                    "error": error}}


@operation(PlaygroundSearch)
def console_playground_search(ctx: Context, p, req: PlaygroundSearch) -> dict:
    """Search as an agent, exactly as it would: its groups, its scopes, the guardrails of each space."""
    ctx.require(p, "agents:impersonate")
    who, persona = _persona(ctx, p, req)
    _allowed(who, "search")
    started = time.perf_counter()
    out = ctx._search(who, rq.SearchRequest(query=req.query, spaces=req.spaces, mode=req.mode, top_k=req.top_k))
    return {**out, "as": persona, "ms": round((time.perf_counter() - started) * 1000)}


@operation(PlaygroundAsk)
def console_playground_ask(ctx: Context, p, req: PlaygroundAsk) -> dict:
    """Ask the language model with an agent's context: what it may read and remember is what the model is given."""
    ctx.require(p, "agents:impersonate")
    who, persona = _persona(ctx, p, req)
    return ask(ctx, who, persona, req)


class MyAsk(rq.Request):
    messages: list[Turn] = Field(min_length=1, max_length=40)


@operation(rq.Empty, audit=False)
def my_playground(ctx: Context, p, req) -> dict:
    """What a signed-in person can ask the model, as the Models page set it up."""
    if console_members.tenant_caller(ctx, p):  # a customer searches; asking a model is the operator's
        return {"llm": {"configured": False, "model": None, "models": [], "error": None}, "defaults": {}, "agents": []}
    return {"llm": {"configured": bool(ctx.cfg.llm_upstream), "model": ctx.cfg.llm_model, "models": [], "error": None},
            "defaults": console_models.playground(ctx), "agents": []}


@operation(MyAsk)
def my_ask(ctx: Context, p, req: MyAsk) -> dict:
    """A person asks the model, given what they may read and remember. They cannot change how it is asked."""
    who = Principal(p.agent, p.user, p.groups, p.scopes, role=p.role, org=p.org, kind=p.kind)
    persona = {"agent": who.agent, "user": who.user, "groups": list(who.groups), "scopes": list(who.scopes),
               "admin": identity.is_admin(who), "self": True}
    return ask(ctx, who, persona, PlaygroundAsk(messages=req.messages))


def ask(ctx: Context, who: Principal, persona: dict, req: PlaygroundAsk) -> dict:
    """The question put to the model as `who`, with their context, and what came back."""
    if console_members.tenant_caller(ctx, who):
        raise ContextgwError("not_found", "nothing is served here")
    if not ctx.cfg.llm_upstream:
        raise ContextgwError("unavailable", "set the language model provider first (Models, Language model)")
    _allowed(who, "augment")
    saved = console_models.playground(ctx)
    asked = {"system": req.system, "temperature": req.temperature, "max_tokens": req.max_tokens,
             "knowledge": req.knowledge, "memory": req.memory, "top_k": req.top_k}
    used = {k: saved[f"playground_{k}"] if v is None else v for k, v in asked.items()}
    system, temperature, max_tokens = used["system"], used["temperature"], used["max_tokens"]
    knowledge, memory, top_k = used["knowledge"], used["memory"], used["top_k"]
    messages = [*([{"role": "system", "content": system}] if system else []), *(t.model_dump() for t in req.messages)]
    started = time.perf_counter()
    if knowledge or memory:
        options = rq.AugmentOptions(spaces=req.spaces if knowledge else [], top_k=top_k, memory=memory)
        # the unwrapped operation: no audit record, rate limit or quota is charged to the agent for a console run
        out = Context.augment.__wrapped__(ctx, who, rq.AugmentRequest(messages=messages, retrieval=options))
        body, sources = out["body"], out["results"]
    else:
        body, sources = {"messages": messages}, []
    found_ms = round((time.perf_counter() - started) * 1000)
    body = {**body, "model": req.model or ctx.cfg.llm_model, "stream": False,
            **({"temperature": temperature} if temperature is not None else {}),
            **({"max_tokens": max_tokens} if max_tokens else {})}
    headers = {"Authorization": f"Bearer {ctx.cfg.llm_api_key}"} if ctx.cfg.llm_api_key else {}
    started = time.perf_counter()
    try:
        raw = request("POST", f"{ctx.cfg.llm_upstream.rstrip('/')}/chat/completions", json=body, headers=headers,
                      timeout=120, attempts=2).content
    except CircuitOpen as e:
        raise ContextgwError("unavailable", f"the model call was skipped: {e}") from None
    except httpx.HTTPStatusError as e:
        raise ContextgwError("unavailable", f"the model provider answered {e.response.status_code}: "
                             f"{e.response.text[:300]}") from None
    except httpx.HTTPError as e:
        raise ContextgwError("unavailable", f"the model call failed ({type(e).__name__})") from None
    chain = list(ctx.guardrails)
    for space_id in {r["space_id"] for r in sources}:
        chain += [g for g in ctx.chain(space_id) if g not in chain]
    cleaned, flags, answer, _ = output.clean(raw, chain)
    try:
        reply = json.loads(cleaned)
    except ValueError:
        reply = {}
    usage = reply.get("usage") if isinstance(reply, dict) and isinstance(reply.get("usage"), dict) else {}
    model = reply.get("model") if isinstance(reply, dict) else None
    return {"answer": answer, "model": model or body["model"], "flags": flags, "sources": sources,
            "prompt": body["messages"], "usage": usage, "as": persona,
            "ms": round((time.perf_counter() - started) * 1000), "retrieval_ms": found_ms}
