# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""What the console can run and tune beyond spaces, models and guardrails: the runtime settings (result limits, the
cache, background sync, the keyword analyzer, freshness, memory, versions, events and telemetry), syncing on demand,
every agent's memories and token usage, the golden-set evaluation and the conformance kit.

Settings are saved with the console's other settings and outlast a restart. They apply at once, except the NATS and
OpenTelemetry endpoints, which are connected at startup: a change there takes effect when the gateway restarts."""

import copy
import importlib.util
import json
import logging
import threading
from collections import deque
from pathlib import Path
from typing import Annotated, Literal

from cachetools import TTLCache
from pydantic import Field, StringConstraints, model_validator

from cx.api.v1 import schemas as rq
from cx.core.config import Config, resolve_env
from cx.core.model import CXError
from cx.db.models import configure
from cx.extensions.console_spaces import WebUrl, read_file, save_setting, setting
from cx.guardrails.content import guard
from cx.guardrails.request import RateLimiter
from cx.services import memory
from cx.services.context import Context, operation
from cx.services.ingest.pipeline import index_version

log = logging.getLogger("cx")
KEY = "runtime"
Analyzer = Annotated[str, StringConstraints(pattern=r"^(english|simple|snowball:[a-z]{2,20})$")]
NatsUrl = Annotated[str, StringConstraints(pattern=r"^(env:[A-Za-z_][A-Za-z0-9_]*|(nats|tls)://\S+)$")]
RESTART = ("nats", "otlp_endpoint")  # connected once, at startup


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
    nats: NatsUrl | Literal["set"] | None = None  # "set": keep the starting URL, which is never shown
    otlp_endpoint: WebUrl | None = None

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
            setattr(cfg, name, resolve_env(s[name]) if name == "nats" else s[name])


def _needs(s: dict) -> None:
    if s.get("analyzer", "").startswith("snowball:") and not importlib.util.find_spec("snowballstemmer"):
        raise CXError("invalid_request", "other languages need the multilingual module; install it first")
    if s.get("nats") and not importlib.util.find_spec("nats"):
        raise CXError("invalid_request", "NATS events need the nats module; install it first")


def current(ctx: Context) -> dict:
    """The settings as the console edits them, with what is running and what cannot be changed here."""
    cfg, saved = ctx.cfg, setting(ctx, KEY) or {}
    values = {name: getattr(cfg, name) for name in FIELDS}
    # a NATS URL may carry credentials: only a reference saved here is shown, else "set" for the starting one
    values["nats"] = saved.get("nats") if "nats" in saved else ("set" if cfg.nats else None)
    running = getattr(ctx, "console_started", {})
    return values | {
        "restart_needed": any(running.get(name) != getattr(cfg, name) for name in RESTART if name in running),
        "storage": {"backend": cfg.backend, "location": cfg.db if cfg.backend == "sqlite" else (
            cfg.collection if cfg.backend == "qdrant" else "PostgreSQL"), "audit": cfg.audit},
        "installed": {"multilingual": bool(importlib.util.find_spec("snowballstemmer")),
                      "nats": bool(importlib.util.find_spec("nats")), "quality": bool(importlib.util.find_spec("ranx")),
                      "conformance": bool(importlib.util.find_spec("jsonschema"))},
        "golden_exists": bool(cfg.golden and Path(cfg.golden).exists()),
    }


def _apply(ctx: Context, s: dict) -> bool:
    """Make settings live. True when indexing changed, so every space should re-index."""
    _needs(s)
    if s.get("golden") and not Path(s["golden"]).is_file():
        raise CXError("invalid_request", f"no golden set at {s['golden']}")
    cfg, pipeline = ctx.cfg, ctx.pipeline
    before = pipeline.version
    _configure(cfg, s)
    with ctx._lock:
        ctx.cache = TTLCache(maxsize=1024, ttl=cfg.cache_ttl) if cfg.cache_ttl else None
    with pipeline.lock:
        configure(cfg.analyzer)
        pipeline.version = index_version(cfg)
    pipeline.changed()
    return pipeline.version != before


@operation(rq.Empty)
def console_runtime(ctx: Context, p, req) -> dict:
    """The runtime settings, as the console edits them."""
    ctx.require_admin(p)
    return current(ctx)


@operation(RuntimeSettings)
def console_set_runtime(ctx: Context, p, req: RuntimeSettings) -> dict:
    """Change the runtime settings. They apply at once (NATS and telemetry at the next restart) and are saved."""
    ctx.require_admin(p)
    s = req.model_dump()
    if s["nats"] == "set":  # leave the starting URL as it is
        s.pop("nats")
    if s.get("nats") and s["nats"].startswith(("nats://", "tls://")) and "@" in s["nats"]:
        raise CXError("invalid_request", "a NATS URL with credentials must be an env:NAME reference")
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
    ctx.require_admin(p)
    if req.space_id and req.space_id not in ctx.cfg.spaces:
        raise CXError("not_found", f"space '{req.space_id}' not found")
    spaces = [req.space_id] if req.space_id else None
    threading.Thread(target=ctx.pipeline.sync, kwargs={"force": req.force, "spaces": spaces}, daemon=True).start()
    return {"accepted": True, "force": req.force,  # the audit record lists the spaces from `spaces`
            "spaces": [{"space_id": sid} for sid in spaces or ctx.cfg.spaces]}


# Agents: their memories and token usage

def _owner(chunk) -> list:
    return json.loads(chunk.acl["read"][0].split(":", 1)[1])  # one owner grant: [agent, user]


def _seen_agents(ctx: Context, limit: int = 5000) -> set[str]:
    """Agents in the newest audit records."""
    audit = Path(ctx.cfg.audit)
    if not audit.exists():
        return set()
    with ctx._lock, open(audit) as f:
        newest = deque(f, maxlen=limit)
    agents = set()
    for line in newest:
        try:
            agent = json.loads(line).get("agent")
        except ValueError:
            continue
        if agent:
            agents.add(agent)
    return agents


@operation(rq.Empty)
def console_agents(ctx: Context, p, req) -> dict:
    """Every agent seen calling or holding memories, with its daily token usage and its memories by user."""
    ctx.require_admin(p)
    held: dict[tuple, list] = {}
    for chunk in ctx.store.chunks([memory.SPACE], []):
        owner = _owner(chunk)
        held.setdefault((owner[0], owner[1] if len(owner) > 1 else None), []).append(chunk)
    agents = _seen_agents(ctx) | {agent for agent, _ in held}
    out = []
    for agent in sorted(agents):
        owners = []
        for (who, user), chunks in sorted(held.items(), key=lambda kv: str(kv[0])):
            if who != agent:
                continue
            newest = sorted(chunks, key=lambda c: c.metadata.get("last_updated", ""), reverse=True)
            owners.append({"user": user, "memories": [
                {"memory_id": c.chunk_id, "content": guard(c.text, ctx.guardrails)[0],
                 "importance": c.metadata.get("importance", 0.5), "last_updated": c.metadata.get("last_updated")}
                for c in newest]})
        out.append({"agent": agent, "usage": ctx.limiter.usage(agent), "owners": owners})
    return {"agents": out, "memory_scope": ctx.cfg.memory_scope, "memory_ttl_days": ctx.cfg.memory_ttl_days}


class ForgetMemories(rq.Request):
    memory_id: str | None = None  # one memory
    agent: str | None = None  # or every memory this agent holds (for `user`, if given)
    user: str | None = None

    @model_validator(mode="after")
    def _one(self):
        if not self.memory_id and not self.agent:
            raise ValueError("name a memory, or the agent whose memories to forget")
        return self


@operation(ForgetMemories)
def console_forget(ctx: Context, p, req: ForgetMemories) -> dict:
    """Forget one memory, or everything an agent holds, optionally only for one user."""
    ctx.require_admin(p)
    chunks = ctx.store.chunks([memory.SPACE], [], chunk_id=req.memory_id) if req.memory_id else [
        c for c in ctx.store.chunks([memory.SPACE], []) if _owner(c)[0] == req.agent
        and (req.user is None or (_owner(c)[1:] or [None])[0] == req.user)]
    if req.memory_id and not chunks:
        raise CXError("not_found", f"memory '{req.memory_id}' not found")
    for chunk in chunks:
        ctx.store.delete_document(memory.SPACE, chunk.document_id)
    ctx.pipeline.changed()
    return {"forgotten": [c.chunk_id for c in chunks]}


# Quality: the golden set and the conformance kit

class EvaluateRequest(rq.Request):
    k: int = Field(5, ge=1, le=50)
    mode: Literal["keyword", "vector", "hybrid"] | None = None


@operation(EvaluateRequest)
def console_evaluate(ctx: Context, p, req: EvaluateRequest) -> dict:
    """Score retrieval on the golden set against the live spaces, as each case's own principal, so a pass also
    proves nothing leaked."""
    ctx.require_admin(p)
    if not importlib.util.find_spec("ranx"):
        raise CXError("invalid_request", "evaluation needs the quality module; install it first")
    if not ctx.cfg.golden or not Path(ctx.cfg.golden).is_file():
        raise CXError("invalid_request", "no golden question set: set its path in Settings")
    if req.mode and req.mode not in ctx.modes:
        raise CXError("invalid_request", f"{req.mode} search needs an embedding model")
    from cx.extensions.quality import evaluate, load_cases
    try:
        cases = load_cases(ctx.cfg.golden)
    except (OSError, KeyError, TypeError, ValueError) as e:
        raise CXError("invalid_request", f"the golden set cannot be read: {e}"[:300]) from None
    # The cases run as their own principals, but on the admin's behalf: agents' rate limits and quotas are neither
    # checked nor spent, and no cached answer stands in for a fresh search.
    trial = copy.copy(ctx)
    trial.limiter, trial.cache = RateLimiter(), None
    report = evaluate(trial, cases, req.k, req.mode)
    report["leaks"] = [{"query": q, "document_id": d} for q, d in report["leaks"]]
    return report | {"golden": ctx.cfg.golden}


def conformance(ctx: Context, base_url: str, token: str) -> dict:
    """Run the conformance kit against this gateway, as the signed-in admin. With a local key set, a token that may
    read nothing is minted for the isolation checks."""
    if not importlib.util.find_spec("jsonschema"):
        raise CXError("invalid_request", "the conformance kit needs the conformance module; install it first")
    from cx.extensions.conformance import run
    restricted = None
    if ctx.cfg.jwks and "://" not in ctx.cfg.jwks and Path(ctx.cfg.jwks).exists():
        from cx.guardrails import identity
        restricted = identity.mint(Path(ctx.cfg.jwks).parent, "conformance-restricted", aud=ctx.cfg.audience,
                                   iss=ctx.cfg.issuer, ttl=600)
    checks = run(base_url, token, restricted)
    return {"url": base_url, "passed": all(c.passed for c in checks), "isolation": restricted is not None,
            "checks": [{"name": c.name, "level": c.level, "passed": c.passed, "detail": c.detail} for c in checks]}


@operation(rq.Empty)
def console_conformance_access(ctx: Context, p, req) -> dict:
    """Admin check, audited, before the kit runs."""
    ctx.require_admin(p)
    return {}


# Startup

def preload(cfg: Config) -> None:
    """Before the gateway is built: runtime settings saved in the console replace the starting ones. If they no
    longer apply, the starting ones stay, so a bad save never stops the gateway."""
    saved = read_file(cfg.console_spaces_file).get("settings", {}).get(KEY)
    if not saved:
        return
    try:
        _needs(saved)
        _configure(cfg, saved)
    except CXError as e:
        log.warning("saved runtime settings not applied: %s", e.message)


def started(ctx: Context) -> None:
    """Note what was connected at startup, so the console can tell when a restart is needed."""
    ctx.console_started = {name: getattr(ctx.cfg, name) for name in RESTART}
