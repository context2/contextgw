# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Guardrails an organization sets for itself: request limits under its plan, and its own content chain."""
import json
import logging
import re
import threading
import time
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import Annotated, Any

from fastapi import APIRouter
from limits import RateLimitItemPerDay, RateLimitItemPerMinute
from pydantic import Field, StringConstraints

from contextgw.api.v1 import schemas as rq
from contextgw.core import plugins
from contextgw.core.model import ContextgwError
from contextgw.extensions import console_groups as org_groups
from contextgw.extensions import console_members as members
from contextgw.guardrails import tenant as kinds
from contextgw.guardrails.content import Denylist, ExfiltrationLinks
from contextgw.guardrails.identity import is_admin
from contextgw.providers.users import table
from contextgw.services.context import LOCKED_GUARDRAILS, Context, operation
from contextgw.tenancy.service import counter_of

log = logging.getLogger("contextgw")

TABLE = "org_guardrails"  # one entry per organization, keyed by its id
FRESH = 2.0  # seconds a request reuses one read of every organization's settings; a change here clears it at once
MOST = 10**9  # the largest limit anyone may type, with no plan limit above it
HOST = r"^(?:\*\.)?[A-Za-z0-9](?:[A-Za-z0-9-]{0,62}\.)*[A-Za-z0-9-]{1,63}$"

# Request limits: field -> (the plan limit that is its ceiling, its unit in a message)
LIMITS = {
    "requests_per_minute": ("requests_per_minute", "requests per minute"),
    "agent_requests_per_minute": ("requests_per_minute", "requests per minute for one agent"),
    "agent_tokens_per_day": ("context_tokens_per_day", "tokens a day for one agent"),
    "tokens_per_response": ("context_tokens_per_day", "tokens in one answer"),
    "searches_per_day": ("searches_per_day", "searches a day"),
}
AGENT_LIMITS = {"requests_per_minute": "agent_requests_per_minute", "tokens_per_day": "agent_tokens_per_day"}


@dataclass
class Param:
    key: str
    label: str
    kind: str  # number, list or choices
    default: Any
    description: str
    low: int | None = None
    high: int | None = None
    choices: list[str] = field(default_factory=list)


@dataclass
class Check:
    title: str
    description: str
    params: list[Param] = field(default_factory=list)


# What an organization may run on answers, by product name: nothing here needs a model, a URL or an outside service
CATALOG = {
    "secrets-redaction": Check("Secret masking", "Hides keys, tokens and passwords in answers."),
    "pii-redaction": Check("Personal data masking", "Hides emails, phone numbers and card numbers.", params=[
        Param("kinds", "Data to hide", "choices", list(kinds.PII_KINDS), "Pick what counts as personal data.",
              choices=list(kinds.PII_KINDS))]),
    "network-pii": Check("IP address masking", "Hides IP addresses found in answers."),
    "invisible-text": Check("Hidden text removal", "Removes invisible characters that can hide instructions."),
    "markup-sanitizer": Check("Hidden markup removal", "Removes scripts, comments and hidden page parts."),
    "exfiltration-links": Check("Link safety", "Removes images and links that could leak data.", params=[
        Param("allow_hosts", "Trusted sites", "list", [], "Links to these sites always stay.", high=50)]),
    "prompt-injection-scan": Check("Prompt injection check", "Flags text that tries to give agents orders."),
    "denylist": Check("Blocked terms", "Hides the words and phrases you list.", params=[
        Param("terms", "Terms", "list", [], "Each term is hidden wherever it appears.", high=200)]),
    "length-limit": Check("Length limit", "Cuts each result to a maximum length.", params=[
        Param("max_characters", "Most characters", "number", 4000, "Longer results are cut here.", 100, 100_000)]),
}
BASELINE = tuple(name for name in CATALOG if name in LOCKED_GUARDRAILS)  # the platform's own: always on, never removed

_cache: dict[tuple, tuple[float, dict]] = {}
_chains: dict[tuple, list] = {}
_lock = threading.Lock()
CURRENT: ContextVar[tuple | None] = ContextVar("org_limits", default=None)  # the request's (org, agent, limits)


# Reading settings, for the console and for every request

def _where(cfg) -> tuple:
    return cfg.token_registry, cfg.dsn, cfg.jwks, cfg.audit


def _all(cfg) -> dict[str, dict]:
    key, now = _where(cfg), time.monotonic()
    with _lock:
        found = _cache.get(key)
        if found and now - found[0] < FRESH:
            return found[1]
    entries = table(cfg, TABLE).all()
    with _lock:
        _cache[key] = (now, entries)
    return entries


def forget() -> None:
    with _lock:
        _cache.clear()
        _chains.clear()


def saved(cfg, org: str) -> dict:
    """One organization's own settings, never another's; empty when it has none."""
    entry = _all(cfg).get(org)
    return entry if isinstance(entry, dict) and entry.get("org") == org else {}


def active(ctx: Context) -> bool:
    """Whether organizations set their own guardrails here: only on a hosted gateway, never a plain install."""
    return bool(ctx.tenancy.managed or ctx.tenancy.tenants)


def ceilings(ctx: Context, org: str) -> dict[str, int | None]:
    """Each limit's ceiling from the organization's plan; none where the plan sets no limit."""
    plan = (ctx.tenancy.plan_of(org).get("limits") or {})
    return {name: plan.get(limit) for name, (limit, _) in LIMITS.items()}


def _clamped(value, cap: int | None) -> int | None:
    """A saved limit within the plan as it is now, so a smaller plan applies at once; none when unusable."""
    if not isinstance(value, int) or isinstance(value, bool) or value < 1:
        return None
    return min(value, cap) if cap is not None else value


def limits_for(ctx: Context, org: str, agent: str) -> dict[str, int]:
    """The organization's own limits that apply to one agent's request; empty when it set none."""
    entry = saved(ctx.cfg, org).get("limits")
    if not isinstance(entry, dict):
        return {}
    caps = ceilings(ctx, org)
    found = {name: _clamped(entry.get(name), caps[name]) for name in LIMITS}
    own = (entry.get("agents") or {}).get(agent) if isinstance(entry.get("agents"), dict) else None
    for key, name in AGENT_LIMITS.items():
        if isinstance(own, dict) and (value := _clamped(own.get(key), caps[name])) is not None:
            found[name] = value
    return {k: v for k, v in found.items() if v is not None}


def build(name: str, params: dict):
    """One check from the catalog with an organization's settings."""
    if name == "pii-redaction":
        return kinds.PersonalData(params.get("kinds"))
    if name == "exfiltration-links":
        return ExfiltrationLinks(allow_hosts=params.get("allow_hosts") or [])
    if name == "denylist":
        return Denylist(terms=params.get("terms") or [])
    if name == "length-limit":
        return kinds.LengthLimit(params.get("max_characters", 4000))
    return plugins.load("guardrail", name)


def chain_for(ctx: Context, org: str) -> list | None:
    """The organization's own content chain, built once per change; none means the platform's, as before."""
    items = saved(ctx.cfg, org).get("chain")
    if not isinstance(items, list) or not items:
        return None
    key = (org, json.dumps(items, sort_keys=True), id(ctx.guardrails))
    with _lock:
        if key in _chains:
            return _chains[key]
    try:
        on = [i for i in items if i.get("on", True)]
        if any(i["id"] not in CATALOG for i in on):
            raise ValueError("a check that is not offered")
        names = {i["id"] for i in on}
        built = [build(name, {}) for name in BASELINE if name not in names]  # never missing, whatever was saved
        built += [build(i["id"], i.get("params") or {}) for i in on]
        built += [g for g in ctx.guardrails if getattr(g, "name", None) not in CATALOG]  # the platform's own extras
    except Exception:  # a broken setting never weakens an answer: the platform's chain runs, baseline included
        log.warning("organization %s has guardrail settings that cannot run; using the platform's", org)
        return None
    with _lock:
        _chains[key] = built
    return built


# Enforcement: wrapped around the gateway's own steps once the console mounts, so src/ stays as it is

def install(ctx: Context) -> None:
    """Apply each organization's guardrails to its own requests and content; nothing changes on a plain install."""
    if getattr(ctx, "_org_guardrails", False):
        return
    ctx._org_guardrails = True
    chain, admit, spend = ctx.chain, ctx.tenancy.admit, ctx.limiter.spend
    results, fit = ctx._results, ctx._fit

    def org_chain(space_id: str) -> list:
        found = chain(space_id)
        space = ctx.cfg.spaces.get(space_id)
        own = chain_for(ctx, space.org or ctx.cfg.default_org) if space is not None and active(ctx) else None
        if own is None:
            return found
        platform = {id(g) for g in ctx.guardrails}
        off = set(space.guardrails_off) - LOCKED_GUARDRAILS
        return [g for g in own if getattr(g, "name", None) not in off] + [g for g in found if id(g) not in platform]

    def org_admit(p, operation: str, rate: bool = True) -> None:
        admit(p, operation, rate)
        CURRENT.set(None)
        if not rate or not active(ctx):
            return
        org = ctx.tenancy.org_of(p)
        if limits := limits_for(ctx, org, p.agent):
            enforce(ctx, org, p.agent, operation, limits)
            CURRENT.set((org, p.agent, limits))

    def org_spend(agent: str, tokens: int) -> None:
        spend(agent, tokens)
        found = CURRENT.get()
        if found and tokens and (daily := found[2].get("agent_tokens_per_day")):
            ctx.limiter.limiter.hit(RateLimitItemPerDay(daily), "contextgw-org-tokens", f"{found[0]}|{found[1]}",
                                    cost=tokens)

    def capped(budget: int | None) -> int | None:
        found = CURRENT.get()
        cap = found[2].get("tokens_per_response") if found else None
        return budget if cap is None else min(budget or cap, cap)

    ctx.chain = org_chain
    ctx.tenancy.admit = org_admit
    ctx.limiter.spend = org_spend
    ctx._results = lambda hits, budget, query=None: results(hits, capped(budget), query)
    ctx._fit = lambda content, flags, budget: fit(content, flags, capped(budget))


def _wait(limiter, item, *keys: str) -> dict[str, str]:
    reset, _ = limiter.get_window_stats(item, *keys)
    return {"Retry-After": str(max(1, int(reset - time.time()) + 1))}


def enforce(ctx: Context, org: str, agent: str, operation: str, limits: dict[str, int]) -> None:
    """Refuse a request over the organization's own limits, counted with the gateway's own counters."""
    sliding, daily = ctx.limiter.sliding, ctx.limiter.limiter
    if n := limits.get("requests_per_minute"):
        item = RateLimitItemPerMinute(n)
        if not sliding.hit(item, "contextgw-org", org):
            raise ContextgwError("rate_limited", f"more than {n} requests per minute for this organization",
                                 _wait(sliding, item, "contextgw-org", org))
    who = f"{org}|{agent}"
    if n := limits.get("agent_requests_per_minute"):
        item = RateLimitItemPerMinute(n)
        if not sliding.hit(item, "contextgw-org-agent", who):
            raise ContextgwError("rate_limited", f"more than {n} requests per minute for this agent",
                                 _wait(sliding, item, "contextgw-org-agent", who))
    if n := limits.get("agent_tokens_per_day"):
        item = RateLimitItemPerDay(n)
        if not daily.test(item, "contextgw-org-tokens", who):
            raise ContextgwError("rate_limited", f"the daily quota of {n} tokens is used up",
                                 _wait(daily, item, "contextgw-org-tokens", who))
    if (n := limits.get("searches_per_day")) and counter_of(operation) == "searches":
        item = RateLimitItemPerDay(n)
        if not daily.hit(item, "contextgw-org-searches", org):
            raise ContextgwError("quota_exceeded", f"your organization allows {n} searches a day",
                                 _wait(daily, item, "contextgw-org-searches", org))


# What the console shows and saves

Limit = Annotated[int, Field(ge=1, le=MOST)] | None
AgentName = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9._@:-]{1,128}$")]
CheckId = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z-]{1,40}$")]


class AgentLimits(rq.Request):
    requests_per_minute: Limit = None
    tokens_per_day: Limit = None


class OrgLimits(rq.Request):
    requests_per_minute: Limit = None
    agent_requests_per_minute: Limit = None
    agent_tokens_per_day: Limit = None
    tokens_per_response: Limit = None
    searches_per_day: Limit = None
    agents: dict[AgentName, AgentLimits] = Field(default_factory=dict, max_length=200)


class ChainItem(rq.Request):
    id: CheckId
    on: bool = True
    params: dict[str, Any] = Field(default_factory=dict)


class OrgChain(rq.Request):
    chain: list[ChainItem] = Field(min_length=1, max_length=len(CATALOG))


def _org(ctx: Context, p) -> str:
    """The caller's organization; only a customer has one here."""
    if not active(ctx) or not members.tenant_caller(ctx, p):
        raise ContextgwError("forbidden", "this gateway's guardrails are set for the whole gateway")
    return ctx.tenancy.org_of(p)


def _within(value: int | None, cap: int | None, unit: str) -> None:
    if value is not None and cap is not None and value > cap:
        raise ContextgwError("invalid_request", f"Your plan allows up to {cap:,} {unit}.")


def _param(check: str, spec: Param, value) -> Any:
    """One setting checked against what the check accepts, in plain words."""
    label = f"{CATALOG[check].title}: {spec.label.lower()}"
    if spec.kind == "number":
        if not isinstance(value, int) or isinstance(value, bool) or not spec.low <= value <= spec.high:
            raise ContextgwError("invalid_request", f"{label} is a whole number from {spec.low:,} to {spec.high:,}.")
        return value
    if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
        raise ContextgwError("invalid_request", f"{label} is a list of words.")
    value = list(dict.fromkeys(v.strip() for v in value if v.strip()))
    if spec.kind == "choices":
        if bad := [v for v in value if v not in spec.choices]:
            raise ContextgwError("invalid_request", f"{label}: {', '.join(bad)} is not one of the choices.")
        if not value:
            raise ContextgwError("invalid_request", f"{label}: pick at least one.")
        return value
    if len(value) > spec.high or any(len(v) > 100 for v in value):
        raise ContextgwError("invalid_request", f"{label} holds up to {spec.high} entries of 100 characters.")
    if spec.key == "allow_hosts" and (bad := [v for v in value if not re.match(HOST, v)]):
        raise ContextgwError("invalid_request", f"{label}: {bad[0]} is not a site name like example.com.")
    return value


def _checked_chain(items: list[ChainItem]) -> list[dict]:
    ids = [i.id for i in items]
    if len(set(ids)) != len(ids):
        raise ContextgwError("invalid_request", "Each check appears once.")
    out = []
    for item in items:
        check = CATALOG.get(item.id)
        if check is None:
            raise ContextgwError("invalid_request", "That check is not available here.")
        if item.id in BASELINE and not item.on:
            raise ContextgwError("invalid_request", f"{check.title} is always on.")
        specs = {s.key: s for s in check.params}
        if unknown := set(item.params) - set(specs):
            raise ContextgwError("invalid_request", f"{check.title} has no setting {min(unknown)}.")
        params = {k: _param(item.id, specs[k], v) for k, v in item.params.items()}
        out.append({"id": item.id, "on": item.on, "params": params})
    if missing := [CATALOG[b].title for b in BASELINE if b not in ids]:
        raise ContextgwError("invalid_request", f"{missing[0]} is always on: it can move, not leave.")
    return out


def _defaults(ctx: Context) -> list[dict]:
    """The chain an organization starts from: the platform's checks it may see, in order, then the rest off."""
    names = [getattr(g, "name", None) for g in ctx.guardrails]
    shown = [n for n in dict.fromkeys(names) if n in CATALOG]
    shown = [b for b in BASELINE if b not in shown] + shown
    return [{"id": n, "on": n in shown, "params": {}} for n in [*shown, *(n for n in CATALOG if n not in shown)]]


def _view(ctx: Context, p, org: str) -> dict:
    entry = saved(ctx.cfg, org)
    limits = entry.get("limits") if isinstance(entry.get("limits"), dict) else {}
    chain = entry.get("chain") if isinstance(entry.get("chain"), list) else None
    caps = ceilings(ctx, org)
    plan = ctx.tenancy.plan_of(org)
    agents = sorted(org_groups.agents_of(ctx, org))
    extra = any(getattr(g, "name", None) not in CATALOG for g in ctx.guardrails)
    current = chain or _defaults(ctx)
    current += [{"id": n, "on": False, "params": {}} for n in CATALOG if n not in {i["id"] for i in current}]
    return {
        "enabled": True, "org_id": org, "can_edit": is_admin(p), "plan": plan.get("name") or plan.get("id"),
        "limits": {name: limits.get(name) for name in LIMITS}, "ceilings": caps,
        "agents": {a: v for a, v in (limits.get("agents") or {}).items() if a in agents}, "agent_choices": agents,
        "chain": [{**i, "params": {s.key: i.get("params", {}).get(s.key, s.default) for s in CATALOG[i["id"]].params}}
                  for i in current if i["id"] in CATALOG],
        "custom": {"limits": bool(limits), "chain": chain is not None},
        "catalog": [{"id": n, "title": c.title, "description": c.description, "locked": n in BASELINE,
                     "params": [vars(s) for s in c.params]} for n, c in CATALOG.items()],
        "skills": {"title": "Skill scan", "description": "Checks every skill before agents can load it."},
        "platform_checks": extra, "updated_at": entry.get("updated_at"), "updated_by": entry.get("updated_by")}


def _save(ctx: Context, p, org: str, **changes) -> None:
    entry = {**saved(ctx.cfg, org), "org": org, **changes, "updated_at": int(time.time()),
             "updated_by": p.user or p.agent}
    entry = {k: v for k, v in entry.items() if v is not None}
    tbl = table(ctx.cfg, TABLE)
    if set(entry) <= {"org", "updated_at", "updated_by"}:
        tbl.take(org)
    else:
        tbl.put(org, entry)
    forget()
    ctx.pipeline.changed()  # cached answers went through the old settings


# Operations: anyone in the organization reads them, its admins change them

@operation(rq.Empty)
def console_org_guardrails(ctx: Context, p, req) -> dict:
    """The organization's guardrails: its limits beside the plan's ceilings, its chain and the checks it may add."""
    ctx.require(p, "me:view")
    if not active(ctx) or not members.tenant_caller(ctx, p):
        return {"enabled": False}
    return _view(ctx, p, ctx.tenancy.org_of(p))


@operation(OrgLimits)
def console_set_org_guardrails_limits(ctx: Context, p, req: OrgLimits) -> dict:
    """Save the organization's request limits, each at or under its plan."""
    ctx.require_admin(p)
    org = _org(ctx, p)
    caps = ceilings(ctx, org)
    for name, (_, unit) in LIMITS.items():
        _within(getattr(req, name), caps[name], unit)
    known = org_groups.agents_of(ctx, org)
    if bad := sorted(set(req.agents) - known):
        raise ContextgwError("invalid_request", f"Not an agent of this organization: {', '.join(bad)}.")
    agents = {}
    for agent, own in req.agents.items():
        for key, name in AGENT_LIMITS.items():
            _within(getattr(own, key), caps[name], f"{LIMITS[name][1]} ({agent})")
        if values := own.model_dump(exclude_none=True):
            agents[agent] = values
    limits = req.model_dump(exclude={"agents"}, exclude_none=True) | ({"agents": agents} if agents else {})
    _save(ctx, p, org, limits=limits or None)
    return _view(ctx, p, org)


@operation(OrgChain)
def console_set_org_guardrails_chain(ctx: Context, p, req: OrgChain) -> dict:
    """Save which checks run on the organization's answers, in order, with their settings."""
    ctx.require_admin(p)
    org = _org(ctx, p)
    chain = _checked_chain(req.chain)
    try:
        for item in chain:
            if item["on"]:
                build(item["id"], item["params"])
    except ValueError as e:
        raise ContextgwError("invalid_request", f"This setting cannot be used: {e}.") from None
    _save(ctx, p, org, chain=chain)
    return _view(ctx, p, org)


class ResetBody(rq.Request):
    part: str = Field("all", pattern=r"^(all|limits|chain)$")


@operation(ResetBody)
def console_reset_org_guardrails(ctx: Context, p, req: ResetBody) -> dict:
    """Go back to the platform's guardrails: the limits, the chain, or both."""
    ctx.require_admin(p)
    org = _org(ctx, p)
    parts = ("limits", "chain") if req.part == "all" else (req.part,)
    _save(ctx, p, org, **dict.fromkeys(parts))
    return _view(ctx, p, org)


def mount(app, ctx: Context, P) -> None:
    """Routes under /cx/v1/admin/console/guardrails/org, and the enforcement behind them."""
    install(ctx)
    api = APIRouter(prefix="/cx/v1/admin/console/guardrails/org")

    @api.get("")
    def org_guardrails(p: P):
        return console_org_guardrails(ctx, p, {})

    @api.put("/limits")
    def set_limits(p: P, req: OrgLimits):
        return console_set_org_guardrails_limits(ctx, p, req)

    @api.put("/chain")
    def set_chain(p: P, req: OrgChain):
        return console_set_org_guardrails_chain(ctx, p, req)

    @api.post("/reset")
    def reset(p: P, req: ResetBody | None = None):
        return console_reset_org_guardrails(ctx, p, req or ResetBody())

    app.include_router(api)
    from contextgw.extensions import skill_policy  # imports this module, so it loads here

    skill_policy.mount(app, ctx, P)
