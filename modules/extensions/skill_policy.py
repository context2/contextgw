# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""What an organization decides about the Skill scan: its policy, quarantine, suppressions and rescans."""
import copy
import hashlib
import json
import logging
import re
import threading
import time
from dataclasses import asdict, fields
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter
from pydantic import Field

from contextgw.api.v1 import schemas as rq
from contextgw.core.model import ContextgwError, Principal, request_id
from contextgw.extensions import skills_store
from contextgw.extensions.console_guardrails import HOST
from contextgw.guardrails import skill_scan as engine
from contextgw.guardrails.identity import is_admin
from contextgw.providers.users import table
from contextgw.services.context import Context, operation

log = logging.getLogger("contextgw")

TABLE = "skill_policy"  # one row per organization, keyed by its id
DEFAULTS = {"block_at": "high", "warn_at": "medium", "trusted_hosts": [], "rules": {}, "suppressions": [],
            "review": {"on": True, "raise_to": "warn"}}
MOST_HOSTS, MOST_SUPPRESSIONS, BATCH, PAUSE, LEASE_SECONDS = 100, 500, 50, 1.0, 3600
RANK = {"pass": 0, "warn": 1, "block": 2}
FINDING_KEYS = {f.name for f in fields(engine.Finding)}


# The policy

def policy_of(ctx: Context, org: str) -> dict:
    """The organization's policy; the defaults where it saved none."""
    row = table(ctx.cfg, TABLE).get(org)
    saved = row if isinstance(row, dict) and row.get("org") == org else {}
    merged = {**copy.deepcopy(DEFAULTS), **{k: v for k, v in saved.items() if k in DEFAULTS}}
    merged["review"] = {**DEFAULTS["review"], **(merged["review"] if isinstance(merged["review"], dict) else {})}
    return {"org": org, **merged, "updated_at": saved.get("updated_at"), "updated_by": saved.get("updated_by")}


def policy_hash(policy: dict) -> str:
    """sha256 of the policy as the scan reads it, so a change that does not matter costs nothing."""
    keep = {k: policy.get(k) for k in DEFAULTS}
    return hashlib.sha256(json.dumps(keep, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def _scoped(policy: dict, name: str) -> dict:
    """The policy as it applies to one skill: only that skill's suppressions count."""
    mine = [s for s in policy.get("suppressions") or () if s.get("skill") == name]
    return {**policy, "suppressions": mine}


def _findings(scan: dict) -> list[engine.Finding]:
    return [engine.Finding(**{**{k: v for k, v in d.items() if k in FINDING_KEYS}, "suppressed": False})
            for d in scan.get("findings") or ()]


def _marked(found: list[engine.Finding], policy: dict) -> list[dict]:
    quiet = {s.get("fingerprint") for s in policy.get("suppressions") or ()}
    out = []
    for f in found:
        locked = f.rule in engine.SKILL_RULES and engine.SKILL_RULES[f.rule].locked
        out.append({**asdict(f), "suppressed": f.fingerprint in quiet and not locked})
    return out


def review_verdict(review: dict | None) -> str | None:
    """What the model alone found in a finished review; older reviews are told apart by what they raised."""
    if not review or review.get("state") != "done":
        return None
    if review.get("model"):
        return review["model"]
    found, static = review.get("verdict"), review.get("static_verdict")
    return found if RANK.get(found, 0) > RANK.get(static, 0) else "pass"


def merged(static: str, scan: dict) -> str:
    """The static verdict, raised by a finished review and never lowered by it."""
    other = review_verdict(scan.get("review"))
    return max(static, other, key=lambda v: RANK.get(v, 0)) if other else static


def _result(found: list[engine.Finding], policy: dict, name: str, old: dict | None = None) -> dict:
    scoped = _scoped(policy, name)
    static = engine.verdict(found, scoped)
    scan = {"static_verdict": static, "rules_version": engine.RULES_VERSION,
            "scanned_at": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"), "counts": engine.counts(found, scoped),
            "findings": _marked(found, scoped), "policy_hash": policy_hash(policy)}
    if old and old.get("review"):
        scan["review"] = old["review"]
    return {**scan, "verdict": merged(static, scan)}


def check_version(ctx: Context, org: str, name: str, files, header, previous: dict | None) -> dict:
    """Scan one version against the organization's policy; what CORE stores with the version."""
    policy = policy_of(ctx, org)
    names = {s["name"] for s in skills_store.of(ctx).skills(org)} - {name}
    found = engine.scan(list(files), header or {}, org_names=names, previous=previous,
                        trusted_hosts=policy["trusted_hosts"], skill_name=name)
    return _result(found, policy, name)


# Quarantine: a version's state follows its verdict

def _reindex_entry(ctx: Context, org: str, name: str) -> None:
    from contextgw.extensions import skills

    try:
        skills._reindex(ctx, org, name)
    except Exception:
        log.exception("skills: could not refresh the search entry of %s", name)


def _top_rules(scan: dict) -> str:
    kept = engine.effective(_findings(scan), {})
    top = max((engine.SEVERITIES.index(f.severity) for f in kept), default=0)
    return ", ".join(dict.fromkeys(f.rule for f in kept if engine.SEVERITIES.index(f.severity) == top))[:80]


def apply_state(ctx: Context, org: str, name: str, n: int, scan: dict, p: Principal | None = None) -> str:
    """Move one version between served and quarantined to match its verdict, and keep `latest` right."""
    store = skills_store.of(ctx)
    version, skill = store.version(org, name, n), store.skill(org, name)
    if version is None or skill is None:
        return "missing"
    was = version.get("state")
    if was == "withdrawn" or skill.get("state") == "deleted":
        return was
    latest = skill.get("latest")
    new = "quarantined" if scan.get("verdict") == "block" else "served"
    if new == was:
        return was
    store.set_version(org, name, n, state=new)
    if new == "quarantined" and latest == n:
        pool = [v["version"] for v in store.versions(org, name) if v["version"] != n and v.get("state") == "served"]
        store.set_skill(org, name, latest=pool[-1] if pool else None, pinned=False)
    elif new == "served" and not skill.get("pinned") and (latest is None or n > latest):
        store.set_skill(org, name, latest=n)
    why = _top_rules(scan) if new == "quarantined" else "checked again"
    who = p or Principal("skill-scan", role="admin", org=org)
    ctx._audit(request_id(), who, "console_skills_state", [],
               extra={"org": org, "detail": f"{name} v{n} {was}->{new} ({why})"})
    _reindex_entry(ctx, org, name)
    return new


def _revisit(ctx: Context, org: str, name: str, v: dict, policy: dict, p: Principal | None = None) -> bool:
    """Decide a stored scan again under a policy, from its findings, without reading any file."""
    scan = v.get("scan") or {}
    key = policy_hash(policy)
    if scan.get("policy_hash") == key:
        return False
    found = _findings(scan)
    new = _result(found, policy, name, scan)
    new["scanned_at"], new["rules_version"] = scan.get("scanned_at", new["scanned_at"]), scan.get("rules_version")
    skills_store.of(ctx).set_version(org, name, v["version"], scan=new)
    apply_state(ctx, org, name, v["version"], new, p)
    return True


def reverdict_org(ctx: Context, org: str, only: str | None = None, p: Principal | None = None) -> int:
    """After a policy change: decide every stored scan again, no rescan; how many versions changed."""
    store, policy, changed = skills_store.of(ctx), policy_of(ctx, org), 0
    for skill in store.skills(org):
        if only is not None and skill["name"] != only:
            continue
        for v in store.versions(org, skill["name"]):
            changed += _revisit(ctx, org, skill["name"], v, policy, p)
    return changed


# Rescans: every version is read again when the rules change

def rescan_version(ctx: Context, org: str, name: str, v: dict, p: Principal | None = None) -> dict:
    """Read the version's files again with the rules and policy of now."""
    store = skills_store.of(ctx)
    files = [engine.SkillFile(f["path"], store.blob(org, f["sha"])) for f in v.get("files") or ()]
    before = [x for x in store.versions(org, name) if x["version"] < v["version"] and x.get("state") != "withdrawn"]
    policy, names = policy_of(ctx, org), {s["name"] for s in store.skills(org)} - {name}
    found = engine.scan(files, v.get("header") or {}, org_names=names, previous=before[-1] if before else None,
                        trusted_hosts=policy["trusted_hosts"], skill_name=name)
    scan = _result(found, policy, name, v.get("scan"))
    store.set_version(org, name, v["version"], scan=scan)
    apply_state(ctx, org, name, v["version"], scan, p)
    return scan


def _lease(store) -> bool:
    """Whether this replica may do the rescans: one row per rules version, taken once."""
    key, jobs = f"rescan:{engine.RULES_VERSION}", store.jobs
    row = {"state": "running", "at": time.time()}
    if jobs.put_if_absent(key, row):
        return True
    held = jobs.get(key) or {}
    if held.get("state") == "running" and time.time() - held.get("at", 0) < LEASE_SECONDS:
        return False
    jobs.take(key)
    return jobs.put_if_absent(key, row)


def _drifted(v: dict) -> bool:
    """A version whose state or verdict no longer follows from its stored scan and review."""
    scan = v.get("scan") or {}
    static = scan.get("static_verdict")
    if not static:
        return False
    verdict = merged(static, scan)
    return verdict != scan.get("verdict") or (v.get("state") == "quarantined") != (verdict == "block")


def rescan_stale(ctx: Context) -> int:
    """Rescan the versions last scanned with other rules, 50 at a time; how many were rescanned."""
    store = skills_store.of(ctx)
    stale = [v for v in table(ctx.cfg, skills_store.VERSIONS).all().values()
             if v.get("state") != "withdrawn"
             and ((v.get("scan") or {}).get("rules_version") != engine.RULES_VERSION or _drifted(v))]
    if not stale or not _lease(store):
        return 0
    done = 0
    for i in range(0, len(stale), BATCH):
        if i:
            time.sleep(PAUSE)
        for v in stale[i:i + BATCH]:
            try:
                rescan_version(ctx, v["org"], v["name"], v)
                done += 1
            except Exception:
                log.exception("skills: could not rescan %s v%s", v.get("name"), v.get("version"))
    store.jobs.put(f"rescan:{engine.RULES_VERSION}", {"state": "done", "at": time.time(), "count": done})
    return done


def start_rescans(ctx: Context) -> None:
    """A background thread: at start, then every `skills_rescan_hours`, rescan what the rules have outgrown."""
    if getattr(ctx, "_skill_rescans", False) or not getattr(ctx.cfg, "skills_enabled", True):
        return
    ctx._skill_rescans = stop = threading.Event()

    def work() -> None:
        while not stop.is_set():
            try:
                rescan_stale(ctx)
            except Exception:
                log.exception("skills: rescan run failed")
            stop.wait(max(1, getattr(ctx.cfg, "skills_rescan_hours", 24)) * 3600)

    threading.Thread(target=work, name="skill-rescans", daemon=True).start()


def _later(fn, *args) -> None:
    threading.Thread(target=fn, args=args, daemon=True).start()


# What the console shows and saves

class ReviewSetting(rq.Request):
    on: bool = True
    raise_to: Literal["warn", "block"] = "warn"


class SuppressionKept(rq.Request):
    fingerprint: str = Field(max_length=64)


class SkillPolicy(rq.Request):
    block_at: Literal["critical", "high", "medium"] = "high"
    warn_at: Literal["critical", "high", "medium", "low"] = "medium"
    trusted_hosts: list[str] = Field(default_factory=list, max_length=MOST_HOSTS)
    rules: dict[str, bool] = Field(default_factory=dict, max_length=len(engine.SKILL_RULES))
    review: ReviewSetting = Field(default_factory=ReviewSetting)
    suppressions: list[SuppressionKept] | None = None


class Rescan(rq.Request):
    name: str = Field(max_length=64)
    version: int = Field(ge=1)


class Suppress(Rescan):
    fingerprint: str = Field(min_length=8, max_length=64)
    reason: str = Field(min_length=3, max_length=500)


def _org(ctx: Context, p) -> str:
    return ctx.tenancy.org_of(p)


def _view(ctx: Context, p, org: str) -> dict:
    policy = policy_of(ctx, org)
    plan = ctx.tenancy.plan_of(org)
    intelligence = getattr(ctx, "intelligence", None)
    try:
        review = intelligence is not None and intelligence.refused_by(p, "skill_review") is None
    except Exception:
        review = False
    catalog = [{"id": r.id, "title": r.title, "description": r.why, "severity": r.severity, "locked": r.locked,
                "default_on": r.default_on} for r in engine.SKILL_RULES.values()]
    return {**{k: policy[k] for k in (*DEFAULTS, "updated_at", "updated_by")}, "org_id": org, "catalog": catalog,
            "can_edit": is_admin(p), "plan": plan.get("name") or plan.get("id"), "review_available": bool(review)}


def _checked(ctx: Context, org: str, req: SkillPolicy) -> dict:
    rank = engine.SEVERITIES.index
    if rank(req.warn_at) > rank(req.block_at):
        raise ContextgwError("invalid_request", "Warnings start at or below the level where a skill is blocked.")
    hosts = list(dict.fromkeys(h.strip().lower() for h in req.trusted_hosts if h.strip()))
    if bad := [h for h in hosts if not re.match(HOST, h)]:
        raise ContextgwError("invalid_request", f"{bad[0]} is not a site name like example.com.")
    for rule, on in req.rules.items():
        if rule not in engine.SKILL_RULES:
            raise ContextgwError("invalid_request", "That check is not available here.")
        if not on and engine.SKILL_RULES[rule].locked:
            raise ContextgwError("invalid_request", f"{engine.SKILL_RULES[rule].title} is always on.")
    current = policy_of(ctx, org)["suppressions"]
    keep = current if req.suppressions is None else [s for s in current
                                                     if s["fingerprint"] in {k.fingerprint for k in req.suppressions}]
    return {"block_at": req.block_at, "warn_at": req.warn_at, "trusted_hosts": hosts,
            "rules": {k: v for k, v in req.rules.items() if v is False}, "suppressions": keep,
            "review": req.review.model_dump()}


def _save(ctx: Context, p, org: str, entry: dict) -> None:
    table(ctx.cfg, TABLE).put(org, {"org": org, **entry, "updated_at": int(time.time()),
                                    "updated_by": p.user or p.agent})


@operation(rq.Empty)
def console_skill_policy(ctx: Context, p, req) -> dict:
    """The organization's skill policy beside the list of checks."""
    ctx.require(p, "me:view")
    return _view(ctx, p, _org(ctx, p))


@operation(SkillPolicy)
def console_set_skill_policy(ctx: Context, p, req: SkillPolicy) -> dict:
    """Save the policy; every stored scan is decided again in the background."""
    ctx.require_admin(p)
    org = _org(ctx, p)
    _save(ctx, p, org, _checked(ctx, org, req))
    _later(reverdict_org, ctx, org, None, p)
    return _view(ctx, p, org)


def _version(ctx: Context, org: str, name: str, n: int) -> dict:
    found = skills_store.of(ctx).version(org, name, n)
    if found is None:
        raise ContextgwError("not_found", f"No version {n} of {name}.")
    return found


@operation(Rescan)
def console_skills_rescan(ctx: Context, p, req: Rescan) -> dict:
    """Read one version's files again with the checks and policy of now."""
    ctx.require_admin(p)
    org = _org(ctx, p)
    scan = rescan_version(ctx, org, req.name, _version(ctx, org, req.name, req.version), p)
    state = skills_store.of(ctx).version(org, req.name, req.version)["state"]
    return {"name": req.name, "version": req.version, "verdict": scan["verdict"], "counts": scan["counts"],
            "state": state, "org_id": org, "skill": req.name}


@operation(Suppress)
def console_skills_suppress(ctx: Context, p, req: Suppress) -> dict:
    """Silence one finding for one skill, with a reason that stays on record. Platform checks cannot be silenced."""
    ctx.require_admin(p)
    org = _org(ctx, p)
    scan = _version(ctx, org, req.name, req.version).get("scan") or {}
    found = next((f for f in scan.get("findings") or () if f.get("fingerprint") == req.fingerprint), None)
    if found is None:
        raise ContextgwError("not_found", "That finding is not in this version.")
    if engine.SKILL_RULES.get(found["rule"]) and engine.SKILL_RULES[found["rule"]].locked:
        raise ContextgwError("forbidden", "This finding is part of the platform's own checks and cannot be silenced.")
    policy = policy_of(ctx, org)
    mine = policy["suppressions"]
    if not any(s["fingerprint"] == req.fingerprint and s.get("skill") == req.name for s in mine):
        if len(mine) >= MOST_SUPPRESSIONS:
            raise ContextgwError("invalid_request", f"Up to {MOST_SUPPRESSIONS} findings can be silenced.")
        mine.append({"fingerprint": req.fingerprint, "skill": req.name, "rule": found["rule"], "reason": req.reason,
                     "by": p.user or p.agent, "at": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")})
    _save(ctx, p, org, {k: policy[k] for k in DEFAULTS})
    reverdict_org(ctx, org, only=req.name, p=p)
    after = skills_store.of(ctx).version(org, req.name, req.version)
    return {"name": req.name, "version": req.version, "verdict": after["scan"]["verdict"], "state": after["state"],
            "org_id": org, "skill": req.name}


def mount(app, ctx: Context, P) -> None:
    """The policy routes, and the rescan and suppress routes of one version."""
    api = APIRouter(prefix="/cx/v1/admin/console")

    @api.get("/guardrails/org/skills")
    def get_policy(p: P):
        return console_skill_policy(ctx, p, {})

    @api.put("/guardrails/org/skills")
    def put_policy(p: P, req: SkillPolicy):
        return console_set_skill_policy(ctx, p, req)

    @api.post("/skills/{name}/versions/{n}/scan")
    def rescan(name: str, n: int, p: P):
        return console_skills_rescan(ctx, p, {"name": name, "version": n})

    @api.post("/skills/{name}/versions/{n}/suppress")
    def suppress(name: str, n: int, req: dict, p: P):
        return console_skills_suppress(ctx, p, {**req, "name": name, "version": n})

    app.include_router(api)
