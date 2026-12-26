# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""What the console can run and tune beyond spaces, models and guardrails."""

import copy
import importlib.util
import json
import logging
import threading
from itertools import islice
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, model_validator

from contextgw.api.v1 import schemas as rq
from contextgw.core.config import Config
from contextgw.core.model import ContextgwError
from contextgw.db.models import configure
from contextgw.extensions import telemetry, trace_view
from contextgw.extensions.console_spaces import read_file, save_setting
from contextgw.guardrails import audit as audit_log
from contextgw.guardrails import identity
from contextgw.guardrails.content import guard
from contextgw.guardrails.request import RateLimiter
from contextgw.providers.cache import open_cache
from contextgw.providers.read_cache import principal
from contextgw.services import memory
from contextgw.services.context import Context, operation
from contextgw.services.ingest.pipeline import index_version

log = logging.getLogger("contextgw")
KEY = "runtime"
Analyzer = Annotated[str, StringConstraints(pattern=r"^(english|simple|snowball:[a-z]{2,20})$")]


class RuntimeSettings(rq.Request):
    max_top_k: int = Field(50, ge=1, le=500)
    default_top_k: int = Field(10, ge=1, le=500)
    cache_ttl: int = Field(0, ge=0, le=86400)  # seconds; 0 turns the result cache off
    sync_interval: int = Field(0, ge=0, le=604800)  # seconds between background syncs; 0 turns them off
    analyzer: Analyzer = "english"
    freshness_half_life_days: float = Field(365.0, ge=0)
    freshness_weight: float = Field(0.1, ge=0, le=1)
    memory_scope: Literal["agent", "user"] = "agent"
    memory_ttl_days: float = Field(0, ge=0)
    versions_keep: int = Field(5, ge=0, le=100)
    golden: str | None = None  # the golden question set, a YAML file on this host

    @model_validator(mode="after")
    def _consistent(self):
        if self.default_top_k > self.max_top_k:
            raise ValueError("the default number of results cannot be more than the maximum")
        if 0 < self.sync_interval < 10:
            raise ValueError("sync at most every 10 seconds, or turn background sync off with 0")
        return self


FIELDS = list(RuntimeSettings.model_fields)


def _configure(cfg: Config, s: dict) -> None:
    for name in FIELDS:
        if name in s:
            setattr(cfg, name, s[name])


def _needs(s: dict) -> None:
    if s.get("analyzer", "").startswith("snowball:") and not importlib.util.find_spec("snowballstemmer"):
        raise ContextgwError("invalid_request", "other languages need the multilingual module; install it first")


def current(ctx: Context) -> dict:
    """The settings as the console edits them, with what is running and what cannot be changed here."""
    cfg = ctx.cfg
    values = {name: getattr(cfg, name) for name in FIELDS}
    return values | {
        "installed": {"multilingual": bool(importlib.util.find_spec("snowballstemmer")),
                      "quality": bool(importlib.util.find_spec("ranx")),
                      "conformance": bool(importlib.util.find_spec("jsonschema"))},
        "golden_exists": bool(cfg.golden and Path(cfg.golden).exists()),
    }


def _apply(ctx: Context, s: dict) -> bool:
    """Make settings live. True when indexing changed, so every space should re-index."""
    _needs(s)
    if s.get("golden") and not Path(s["golden"]).is_file():
        raise ContextgwError("invalid_request", f"no golden set at {s['golden']}")
    cfg, pipeline = ctx.cfg, ctx.pipeline
    before = pipeline.version
    _configure(cfg, s)
    with ctx._lock:
        ctx.cache = open_cache(cfg.cache_store, cfg.cache_ttl)  # the same kind as at startup, Valkey included
    with pipeline.lock:
        configure(cfg.analyzer)
        pipeline.version = index_version(cfg)
    pipeline.changed()
    return pipeline.version != before


@operation(rq.Empty)
def console_runtime(ctx: Context, p, req) -> dict:
    """The runtime settings, as the console edits them."""
    ctx.require(p, "runtime:edit")
    return current(ctx)


@operation(RuntimeSettings)
def console_set_runtime(ctx: Context, p, req: RuntimeSettings) -> dict:
    """Change the runtime settings. They apply at once (telemetry at the next restart) and are saved."""
    ctx.require(p, "runtime:edit")
    s = req.model_dump()
    reindex = _apply(ctx, s)
    save_setting(ctx, KEY, s)
    if reindex:
        threading.Thread(target=ctx.pipeline.sync, kwargs={"force": True}, daemon=True).start()
    return current(ctx) | {"reindexing": reindex}


# Syncing on demand

class SyncNow(rq.Request):
    space_id: str | None = None  # none: every space
    force: bool = False  # re-index unchanged documents too


@operation(SyncNow)
def console_sync(ctx: Context, p, req: SyncNow) -> dict:
    """Sync one space, or all of them, in the background; the console hears when it finishes."""
    if req.space_id:
        ctx.require_space(p, "spaces:manage", req.space_id)
        ctx.space(p, req.space_id)
    else:
        ctx.require_admin(p)
    everything = None if ctx.tenancy.reach(p, True) is None else list(ctx.spaces_of(p))  # an organization's own
    spaces = [req.space_id] if req.space_id else everything
    threading.Thread(target=ctx.pipeline.sync, kwargs={"force": req.force, "spaces": spaces}, daemon=True).start()
    return {"accepted": True, "force": req.force,  # the audit record lists the spaces from `spaces`
            "spaces": [{"space_id": sid} for sid in spaces or ctx.spaces_of(p)]}


# Agents: their memories and token usage

LIMITS = "agent_limits"
RATES = "agent_rates"


class AgentLimit(rq.Request):
    agent: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9._@-]{1,128}$")]
    tokens_per_day: int | None = Field(None, ge=0)  # none: the gateway's default; 0: no limit
    rate_per_minute: int | None = Field(None, ge=0, le=100000)  # none: the gateway's default; 0: no limit


def _set(limits: dict, agent: str, value: int | None) -> dict:
    """A new dict, so a request mid-check sees one whole."""
    return {a: n for a, n in {**limits, agent: value}.items() if n is not None}


@operation(AgentLimit)
def console_set_agent_limit(ctx: Context, p, req: AgentLimit) -> dict:
    """Set the tokens an agent may receive per day and the requests it may make per minute."""
    ctx.require(p, "agents:manage")  # a quota is the gateway's to set, not the agent's owner
    tokens = _set(ctx.cfg.agent_tokens_per_day, req.agent, req.tokens_per_day)
    rates = _set(ctx.cfg.agent_rate_per_minute, req.agent, req.rate_per_minute)
    ctx.cfg.agent_tokens_per_day = ctx.limiter.per_agent = tokens
    ctx.cfg.agent_rate_per_minute = ctx.limiter.rate_per_agent = rates
    save_setting(ctx, LIMITS, tokens)
    save_setting(ctx, RATES, rates)
    return {"agent": req.agent, "tokens_per_day": req.tokens_per_day, "rate_per_minute": req.rate_per_minute,
            "usage": ctx.limiter.usage(req.agent)}


def _owner(chunk) -> list:
    return json.loads(chunk.acl["read"][0].split(":", 1)[1])  # one owner grant: [agent, user], and the org if not root


def _org(owner: list) -> str | None:
    return owner[2] if len(owner) > 2 else None


def _held(ctx: Context, p, chunks: list) -> list:
    """The memories among these that belong to an organization the caller reaches."""
    return [c for c in chunks if ctx.reaches(p, _org(_owner(c)))]


def who(p) -> str:
    """How the registry names a person who issues tokens."""
    return p.user or p.agent


def owned_agents(ctx: Context, p) -> set[str]:
    """The agents whose tokens this caller issued."""
    mine = who(p)
    return {e["subject"] for e in identity.tokens(identity.registry(ctx.cfg)).values() if e.get("owner") == mine}


def require_agent(ctx: Context, p, agent: str, permission: str) -> None:
    """A role with the permission reaches every agent; one with only `agents:own` reaches the agents it issued."""
    if identity.has(p, permission):
        return
    ctx.require(p, "agents:own")
    if agent not in owned_agents(ctx, p):
        raise ContextgwError("forbidden", f"{agent} is not an agent you issued a token for")


def _seen_agents(ctx: Context, p, limit: int = 5000) -> set[str]:
    """Agents in the newest audit records, of the organizations the caller reaches."""
    agents, people = set(), identity.people(ctx.cfg)
    for record in islice(audit_log.newest(ctx.cfg.audit), limit):
        if identity.is_agent(record, people) and ctx.reaches(p, record.get("org")):  # never the plane or a person
            agents.add(record["agent"])
    return agents


@operation(rq.Empty)
def console_agents(ctx: Context, p, req) -> dict:
    """Every agent seen calling or holding memories, with its daily token usage and its memories by user."""
    ctx.require(p, "agents:own")
    return ctx.reads.cached(("agents", "tokens", "usage", "guardrails", "settings"), ("agents", principal(p)),
                            lambda: _agents(ctx, p), 15)


def _agents(ctx: Context, p) -> dict:
    seen = _seen_agents(ctx, p)
    held: dict[tuple, list] = {}
    for chunk in ctx.store.chunks([memory.SPACE], []):
        owner = _owner(chunk)
        if not ctx.reaches(p, _org(owner)):
            continue  # another organization's agent and its memories
        held.setdefault((owner[0], owner[1] if len(owner) > 1 else None), []).append(chunk)
    agents = (seen | {agent for agent, _ in held}) - identity.people(ctx.cfg)
    if not identity.has(p, "agents:view"):
        agents &= owned_agents(ctx, p)
    out = []
    for agent in sorted(agents):
        owners = []
        for (who, user), chunks in sorted(held.items(), key=lambda kv: str(kv[0])):
            if who != agent:
                continue
            newest = sorted(chunks, key=lambda c: c.metadata.get("last_updated", ""), reverse=True)
            owners.append({"user": user, "memories": [
                {"memory_id": c.chunk_id, "content": guard(c.text, ctx.guardrails)[0],
                 "importance": c.metadata.get("importance", 0.5), "last_updated": c.metadata.get("last_updated"),
                 "last_accessed": c.metadata.get("accessed"), "hits": c.metadata.get("hits", 0),
                 "origin": c.metadata.get("origin", "remember"), "pinned": bool(c.metadata.get("pinned")),
                 "source_turn": guard(c.metadata.get("source_turn") or "", ctx.guardrails)[0] or None}
                for c in newest]})
        out.append({"agent": agent, "usage": ctx.limiter.usage(agent), "owners": owners,
                    "token_limit": ctx.cfg.agent_tokens_per_day.get(agent),
                    "rate_limit": ctx.cfg.agent_rate_per_minute.get(agent)})
    return {"agents": out, "memory_scope": ctx.cfg.memory_scope, "memory_ttl_days": ctx.cfg.memory_ttl_days,
            "tokens_per_day": ctx.cfg.tokens_per_day,
            "rate_per_minute": ctx.cfg.rate_per_minute}


class ForgetMemories(rq.Request):
    memory_id: str | None = None  # one memory
    agent: str | None = None  # or every memory this agent holds (for `user`, if given)
    user: str | None = None

    @model_validator(mode="after")
    def _one(self):
        if not self.memory_id and not self.agent:
            raise ValueError("name a memory, or the agent whose memories to forget")
        return self


class PinMemory(rq.Request):
    memory_id: str
    pinned: bool = True


@operation(PinMemory)
def console_pin_memory(ctx: Context, p, req: PinMemory) -> dict:
    """Pin a memory so it never fades or expires, or let it age again."""
    chunks = _held(ctx, p, ctx.store.chunks([memory.SPACE], [], chunk_id=req.memory_id))
    if not chunks:
        raise ContextgwError("not_found", f"memory '{req.memory_id}' not found")
    require_agent(ctx, p, _owner(chunks[0])[0], "memories:manage")
    ctx.memories.pin(chunks, req.pinned)
    return {"memory_id": req.memory_id, "pinned": req.pinned}


@operation(ForgetMemories)
def console_forget(ctx: Context, p, req: ForgetMemories) -> dict:
    """Forget one memory, or everything an agent holds, optionally only for one user."""
    chunks = _held(ctx, p, ctx.store.chunks([memory.SPACE], [], chunk_id=req.memory_id) if req.memory_id else [
        c for c in ctx.store.chunks([memory.SPACE], []) if _owner(c)[0] == req.agent
        and (req.user is None or (_owner(c)[1:] or [None])[0] == req.user)])
    if req.memory_id and not chunks:
        raise ContextgwError("not_found", f"memory '{req.memory_id}' not found")
    for agent in {_owner(c)[0] for c in chunks} | ({req.agent} if req.agent else set()):
        require_agent(ctx, p, agent, "memories:manage")
    for chunk in chunks:
        ctx.store.delete_document(memory.SPACE, chunk.document_id)
    ctx.pipeline.changed()
    return {"forgotten": [c.chunk_id for c in chunks]}


# Quality: the golden set and the conformance kit

class TraceList(rq.Request):
    limit: int = Field(200, ge=1, le=1000)


class TraceRef(rq.Request):
    trace_id: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{32}$")]


@operation(TraceList)
def console_traces(ctx: Context, p, req: TraceList) -> dict:
    """Recent traces of the caller's organizations, newest first; the console's own calls are left out."""
    ctx.require(p, "traces:view")
    admin = identity.is_admin(p)
    everything = trace_view.sees_all(p, admin)
    reach = None if everything else ctx.tenancy.reach(p, admin)
    found = telemetry.traces(1000, hidden=("contextgw.console_", "contextgw.admin_"))
    mine = [t for t in found if trace_view.held(t, reach, ctx.cfg.default_org)][:req.limit]
    return {"traces": mine if everything else [trace_view.summary(t) for t in mine]}


@operation(TraceRef)
def console_trace(ctx: Context, p, req: TraceRef) -> dict:
    """One trace's spans, timed from its start; a trace of another organization is not found."""
    ctx.require(p, "traces:view")
    admin = identity.is_admin(p)
    everything = trace_view.sees_all(p, admin)
    reach = None if everything else ctx.tenancy.reach(p, admin)
    found = telemetry.trace_spans(req.trace_id)
    if not found or not trace_view.held(telemetry.root_of(found), reach, ctx.cfg.default_org):
        raise ContextgwError("not_found", f"trace '{req.trace_id}' is not held by this gateway")
    return {"trace_id": req.trace_id, "spans": found if everything else trace_view.spans(found)}


class EvaluateRequest(rq.Request):
    k: int = Field(5, ge=1, le=50)
    mode: Literal["keyword", "vector", "hybrid"] | None = None


@operation(EvaluateRequest)
def console_evaluate(ctx: Context, p, req: EvaluateRequest) -> dict:
    """Score retrieval on the golden set against the live spaces, as each case's own principal."""
    ctx.require(p, "quality:view")
    if not importlib.util.find_spec("ranx"):
        raise ContextgwError("invalid_request", "evaluation needs the quality module; install it first")
    if not ctx.cfg.golden or not Path(ctx.cfg.golden).is_file():
        raise ContextgwError("invalid_request", "no golden question set: set its path in Settings")
    if req.mode and req.mode not in ctx.modes:
        raise ContextgwError("invalid_request", f"{req.mode} search needs an embedding model")
    from contextgw.extensions.quality import evaluate, load_cases
    try:
        cases = load_cases(ctx.cfg.golden)
    except (OSError, KeyError, TypeError, ValueError) as e:
        raise ContextgwError("invalid_request", f"the golden set cannot be read: {e}"[:300]) from None
    # Cases run on the admin's behalf: no rate limits or quotas are checked or spent, and no cached answers are used.
    trial = copy.copy(ctx)
    trial.limiter, trial.cache = RateLimiter(), None
    report = evaluate(trial, cases, req.k, req.mode)
    report["leaks"] = [{"query": q, "document_id": d} for q, d in report["leaks"]]
    return report | {"golden": ctx.cfg.golden}


def conformance(ctx: Context, base_url: str, token: str) -> dict:
    """Run the conformance kit against this gateway, as the signed-in admin."""
    if not importlib.util.find_spec("jsonschema"):
        raise ContextgwError("invalid_request", "the conformance kit needs the conformance module; install it first")
    from contextgw.extensions.conformance import run
    restricted = None
    if ctx.cfg.jwks and "://" not in ctx.cfg.jwks and Path(ctx.cfg.jwks).exists():
        restricted = identity.mint(Path(ctx.cfg.jwks).parent, "conformance-restricted", aud=ctx.cfg.audience,
                                   iss=ctx.cfg.issuer, ttl=600, reg=identity.registry(ctx.cfg))
    checks = run(base_url, token, restricted)
    return {"url": base_url, "passed": all(c.passed for c in checks), "isolation": restricted is not None,
            "checks": [{"name": c.name, "level": c.level, "passed": c.passed, "detail": c.detail} for c in checks]}


@operation(rq.Empty)
def console_conformance_access(ctx: Context, p, req) -> dict:
    """Admin check, audited, before the kit runs."""
    ctx.require(p, "runtime:edit")
    return {}


# Startup

def preload(cfg: Config) -> None:
    """Before the gateway is built: runtime settings saved in the console replace the starting ones."""
    settings = read_file(cfg.console_spaces_file).get("settings", {})
    if isinstance(settings.get(LIMITS), dict):
        cfg.agent_tokens_per_day = dict(settings[LIMITS])
    if isinstance(settings.get(RATES), dict):
        cfg.agent_rate_per_minute = dict(settings[RATES])
    saved = settings.get(KEY)
    if not saved:
        return
    try:
        _needs(saved)
        _configure(cfg, saved)
    except ContextgwError as e:
        log.warning("saved runtime settings not applied: %s", e.message)

