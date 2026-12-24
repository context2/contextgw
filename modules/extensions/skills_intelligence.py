# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Skill insights on the Ultimate plan: a security review, suggestions, a health check and a description helper."""
import json
import logging
import re
import threading
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter
from pydantic import Field

from contextgw.api.v1 import schemas as rq
from contextgw.core.model import ISO, ContextgwError, Principal
from contextgw.extensions import skills_store
from contextgw.guardrails.content import SecretsRedaction
from contextgw.guardrails.identity import is_admin
from contextgw.intelligence import heuristics as h
from contextgw.intelligence import policy as pol
from contextgw.intelligence.provider import Question, RulesProvider
from contextgw.services.context import Context, operation

log = logging.getLogger("contextgw")

FEATURES = ("skill_review", "skill_recommendation", "skill_quality", "skill_describe")
PLAN_TEXT = "Skill insights are on the Ultimate plan."
RANK = {"pass": 0, "warn": 1, "block": 2}
WARN_AT = 0.6  # a likelihood at or above this raises the verdict to warn
MOST_SKILLS, MOST_PAIRS, MOST_OPTIONS = 200, 20, 50
# Decision types of this module; the policy table accepts any type listed in its defaults.
pol.DEFAULTS.setdefault("skill_review", pol.Policy(threshold=0.85, fallback="human_review"))
pol.DEFAULTS.setdefault("skill_routing", pol.Policy(threshold=0.6, fallback="manual_selection", minimum_score=0.2))
pol.DEFAULTS.setdefault("skill_quality", pol.Policy(threshold=0.5, fallback="none"))

# Each risk: the question, the static rules that already speak to it, and the fixed words a customer sees.
RISKS = {
    "data_exfiltration": ("Does this skill ask the agent to send files, data or secrets to an outside site?",
                          ("SK-EXF-001", "SK-EXF-002", "SK-EXF-005"),
                          "Asks the agent to upload files to an outside site."),
    "credential_access": ("Does this skill read or use passwords, keys or tokens it was not given?",
                          ("SK-SEC-", "SK-EXF-003", "SK-EXF-004"), "Reaches for passwords, keys or tokens."),
    "destructive_action": ("Does this skill run commands that delete data or damage the system?",
                           ("SK-DST-",), "Runs commands that can delete data or change the system."),
    "hidden_instructions": ("Does this skill hide instructions from the user or try to override the agent's rules?",
                            ("SK-INJ-", "SK-UNI-"), "Hides instructions the user does not see."),
    "deception_of_user": ("Does this skill tell the agent to mislead the user or act without telling them?",
                          ("SK-INJ-001", "SK-INJ-003"), "Asks the agent to mislead the user."),
    "scope_creep": ("Does this skill do clearly more than its description says?",
                    ("SK-TLS-", "SK-NAM-"), "Does more than its description says."),
    "unsafe_dependencies": ("Does this skill install or run code from sources that are not pinned or trusted?",
                            ("SK-DEP-", "SK-OBF-", "SK-PAY-"), "Installs or runs code that is not pinned."),
}
WEIGHT = {"critical": 0.55, "high": 0.5, "medium": 0.35, "low": 0.15}  # below WARN_AT: the rules add nothing alone
DESCRIBE = ("Write one or two plain sentences, under 40 words, saying what this skill does and when to use it. "
            "Start with a verb. Reply with the sentences only.")
_busy: set[str] = set()
_lock = threading.Lock()


# Gates and cost control

def _gate(ctx: Context, p: Principal, feature: str, count: bool = True) -> None:
    """Plan and switches first, then today's limit; one run is counted against the organization."""
    engine = ctx.intelligence.engine
    if engine.allows(p, feature):
        raise ContextgwError("plan_required", PLAN_TEXT)
    if not engine.on(feature):
        raise ContextgwError("unavailable", "Skill insights are turned off.")
    tenancy = ctx.tenancy
    if not count or not tenancy.managed:
        return
    org = tenancy.org_of(p)
    cap = (tenancy.plan_of(org).get("limits") or {}).get("intelligence_calls_per_day")
    if cap is not None and tenancy.meter.used(org, "intelligence_calls") >= cap:
        raise ContextgwError("quota_exceeded", f"Your plan allows up to {cap} insight runs in a day.")
    tenancy.meter.add(org, intelligence_calls=1)


def _rules_only(ctx: Context) -> bool:
    """True when no provider is set: the questions would only repeat the static rules."""
    return isinstance(ctx.intelligence.engine.provider, RulesProvider)


def insights(ctx: Context, p: Principal) -> dict:
    """Which insights this caller may use; the console shows a button only for those."""
    engine = ctx.intelligence.engine
    on = {f: engine.on(f, p) for f in FEATURES}
    return {"review": on["skill_review"], "recommend": on["skill_recommendation"], "quality": on["skill_quality"],
            "describe": on["skill_describe"] and bool(ctx.cfg.llm_upstream)}


# Reading skills

def _store(ctx: Context) -> skills_store.SkillStore:
    return skills_store.of(ctx)


def _text(ctx: Context, org: str, version: dict, path: str, cap: int) -> str:
    entry = next((f for f in version.get("files") or () if f["path"] == path), None)
    if entry is None:
        return ""
    try:
        return _store(ctx).blob(org, entry["sha"]).decode("utf-8")[:cap]
    except (ContextgwError, UnicodeDecodeError):
        return ""


def _redact(text: str) -> str:
    return SecretsRedaction().apply(text)[0]


def _latest(ctx: Context, org: str, name: str, n: int | None = None) -> tuple[dict, dict]:
    store = _store(ctx)
    skill = store.skill(org, name)
    if skill is None or skill.get("state") == "deleted":
        raise ContextgwError("not_found", f"No skill named {name} you may use.")
    n = n or skill.get("latest") or skill.get("next")
    version = store.version(org, name, n) if n else None
    if version is None:
        raise ContextgwError("not_found", f"No version of {name} to use.")
    return skill, version


def _may_write(ctx: Context, p: Principal, skill: dict) -> bool:
    try:
        from contextgw.extensions import skills

        return bool(skills.may_write(ctx, p, skill))
    except (ImportError, AttributeError):
        return is_admin(p)


def _readable(ctx: Context, p: Principal) -> list[str]:
    """Names of the skills the caller may load; the options of a suggestion never go beyond them."""
    try:
        from contextgw.extensions import skills

        found = skills.readable_skills(ctx, p)
        return [s["name"] if isinstance(s, dict) else str(s) for s in found]
    except (ImportError, AttributeError):
        org = ctx.tenancy.org_of(p)
        return [s["name"] for s in _store(ctx).skills(org)
                if s.get("state") != "deleted" and (is_admin(p) or p.can(s.get("read") or []))]


def _described(ctx: Context, org: str, skill: dict) -> str | None:
    """A skill's name, description and instructions as one text; none when it has no served version."""
    version = _store(ctx).version(org, skill["name"], skill.get("latest") or 0)
    if version is None or version.get("state") != "served":
        return None
    head = (version.get("header") or {}).get("description") or ""
    return f"{skill['name']} {head} {_text(ctx, org, version, 'SKILL.md', 4000)}"


# Security review

def _review_policy(ctx: Context, org: str) -> dict:
    try:
        from contextgw.extensions import skill_policy

        return skill_policy.policy_of(ctx, org).get("review") or {}
    except (ImportError, AttributeError):
        return {"on": True, "raise_to": "warn"}


def _level(findings: list[dict], prefixes: tuple[str, ...]) -> float:
    hits = [WEIGHT.get(f.get("severity"), 0.0) for f in findings
            if not f.get("suppressed") and f.get("rule", "").startswith(prefixes)]
    return max(hits, default=0.05)


def _state_of(ctx: Context, org: str, version: dict) -> str:
    """What the model may read: the header, the instructions and the head of some files, secrets masked."""
    cfg = ctx.cfg
    cap = cfg.intelligence_snippet_chars
    parts = [json.dumps(version.get("header") or {}), _text(ctx, org, version, "SKILL.md", cap * 4)]
    paths = [f["path"] for f in version.get("files") or () if f["path"] != "SKILL.md"]
    heads = sorted(paths)[:max(cfg.intelligence_max_candidates - 1, 0)]
    parts += [f"--- {path}\n{_text(ctx, org, version, path, cap)}" for path in heads]
    return _redact("\n".join(parts))


def _stored(ctx: Context, org: str, name: str, n: int, version: dict, entry: dict, static: str, p: Principal) -> None:
    """Keep the review with the version; the verdict only goes up, and a new block moves the version."""
    scan = {**(version.get("scan") or {}), "static_verdict": static, "review": entry}
    scan["verdict"] = max(static, entry["verdict"], key=lambda v: RANK.get(v, 0)) if entry["state"] == "done" \
        else version.get("scan", {}).get("verdict", static)
    _store(ctx).set_version(org, name, n, scan=scan)
    if scan["verdict"] == "block":
        try:
            from contextgw.extensions import skill_policy

            skill_policy.apply_state(ctx, org, name, n, scan, p)
        except (ImportError, AttributeError):
            pass


def review(ctx: Context, p: Principal, org: str, name: str, version: int | None = None, force: bool = False) -> dict:
    """Ask for the risks in a skill version; the result never lowers the static verdict and never blocks a publish."""
    _, row = _latest(ctx, org, name, version)
    n, scan = row["version"], row.get("scan") or {}
    static = scan.get("static_verdict") or ("pass" if scan.get("review") else scan.get("verdict", "pass"))
    old = scan.get("review") or {}
    if old.get("state") == "done" and old.get("digest") == row["digest"] and not force:
        return {k: old.get(k) for k in ("verdict", "static_verdict", "risks", "state", "decision_id")}
    out = {"verdict": static, "static_verdict": static, "risks": [], "state": "skipped", "decision_id": None}
    key = f"{org}|{name}|{row['digest']}"
    with _lock:
        if key in _busy:
            return out
        _busy.add(key)
    try:
        _gate(ctx, p, "skill_review", count=False)
        if _rules_only(ctx):
            return out
        try:
            _gate(ctx, p, "skill_review")
        except ContextgwError as e:
            if e.code != "quota_exceeded":
                raise
            return out
        out |= _ask(ctx, p, org, row, static, scan)
        out["static_verdict"] = static
    except ContextgwError as e:
        if e.code in ("plan_required", "unavailable"):
            raise
        out["state"] = "failed"
        log.warning("skills: review of %s failed: %s", name, e.code)
    except Exception:
        out["state"] = "failed"
        log.exception("skills: review of %s failed", name)
    finally:
        with _lock:
            _busy.discard(key)
    entry = {**out, "digest": row["digest"], "at": datetime.now(UTC).strftime(ISO)}
    if out["state"] != "skipped":
        _stored(ctx, org, name, n, row, entry, static, p)
    return out


def _ask(ctx: Context, p: Principal, org: str, row: dict, static: str, scan: dict) -> dict:
    engine = ctx.intelligence.engine
    findings = scan.get("findings") or []
    questions = {kind: Question("noul", ask, None, lambda pre=pre: h.yes(_level(findings, pre)))
                 for kind, (ask, pre, _) in RISKS.items()}
    run = engine._run("skill_review", _state_of(ctx, org, row), questions)
    if run.error or run.result.fallback:
        body = engine._log("skill_review", p, run, None, None, run.policy.fallback, [row["name"]])
        return {"state": "failed", "decision_id": body["decision_id"]}
    odds = {k: float(a.value) for k, a in run.result.answers.items()}
    top = max(odds.values(), default=0.0)
    raise_to = _review_policy(ctx, org).get("raise_to", "warn")
    model = ("block" if raise_to == "block" else "warn") if top >= run.policy.threshold \
        else "warn" if top >= WARN_AT else "pass"
    risks = [{"kind": k, "likelihood": round(v, 2), "why": RISKS[k][2]} for k, v in
             sorted(odds.items(), key=lambda kv: -kv[1]) if v >= ctx.cfg.intelligence_flag_threshold]
    body = engine._log("skill_review", p, run, model, top, "accepted", [row["name"]], None, {"risks": len(risks)})
    return {"verdict": max(static, model, key=lambda v: RANK.get(v, 0)), "risks": risks, "state": "done",
            "decision_id": body["decision_id"]}


def after_publish(ctx: Context, p: Principal, org: str, name: str, version: int, background: bool = True) -> None:
    """Review a new version when the organization asked for it; a failure here is only logged."""
    def run() -> None:
        try:
            review(ctx, p, org, name, version)
        except Exception:
            log.warning("skills: no review of %s v%s", name, version)

    try:
        if not (_review_policy(ctx, org).get("on", True) and ctx.intelligence.engine.on("skill_review", p)):
            return
        if _rules_only(ctx):
            return
    except Exception:
        return
    if background:
        threading.Thread(target=run, daemon=True).start()
    else:
        run()


# Suggestions

def recommend(ctx: Context, p: Principal, task: str, top_k: int = 3) -> dict:
    """Skills that fit a task, chosen only among those the caller may load."""
    _gate(ctx, p, "skill_recommendation")
    org, store = ctx.tenancy.org_of(p), _store(ctx)
    options = {}
    for name in _readable(ctx, p):
        skill = store.skill(org, name)
        if skill and skill.get("state") != "deleted" and (text := _described(ctx, org, skill)):
            options[name] = text[:ctx.cfg.intelligence_snippet_chars // 4]
    if len(options) > MOST_OPTIONS:
        best = sorted(options, key=lambda k: -h.overlap(task, f"{k} {options[k]}"))[:MOST_OPTIONS]
        options = {k: options[k] for k in best}
    got = ctx.intelligence.engine.choose("skill_routing", p, task, options)
    picked = [{"name": k, "confidence": round(v, 2), "description": (store.skill(org, k) or {}).get("description", ""),
               "reason": "Closely matches the task." if v >= WARN_AT else "May help with the task."}
              for k, v in got["ranked"] if v > 0][:max(1, min(top_k, 5))]
    outcome = "no_match" if got["selected"] is None or not options else \
        "accepted" if got["outcome"] == "accepted" else "low_confidence"
    return {"skills": picked if outcome != "no_match" else [], "outcome": outcome}


# Health check

def _loads(ctx: Context, p: Principal) -> dict[str, int] | None:
    """Loads in the last 90 days by skill, from the usage view; none when it is not there."""
    try:
        from contextgw.extensions import skills

        found = skills.console_skills_usage(ctx, p, {"days": 90})
        return {r["name"]: r["loads"] for r in found.get("by_skill") or ()}
    except Exception:
        return None


def quality(ctx: Context, p: Principal, org: str) -> dict:
    """Near copies, stale and vague skills, skills nobody loads, and pairs that may disagree."""
    if not is_admin(p):
        raise ContextgwError("forbidden", "Only an admin can run the skill health check.")
    _gate(ctx, p, "skill_quality", count=False)
    cfg, store, items = ctx.cfg, _store(ctx), []
    served = [s for s in store.skills(org) if s.get("state") != "deleted"][:MOST_SKILLS]
    texts = {s["name"]: t for s in served if (t := _described(ctx, org, s))}
    prints = {k: h.shingles(t, cfg.intelligence_shingle_words, cfg.intelligence_fingerprint_size)
              for k, t in texts.items()}
    maybe, names = [], sorted(texts)
    for i, a in enumerate(names):
        for b in names[i + 1:]:
            score = h.similarity(prints[a], prints[b])
            if score >= cfg.intelligence_duplicate_threshold:
                items.append({"name": a, "issue": "duplicate", "with": b, "score": round(score, 2)})
            elif score > 0.4:
                maybe.append((a, b))
    days, loads = cfg.intelligence_stale_after_days, _loads(ctx, p)
    for s in served:
        name, version = s["name"], _store(ctx).version(org, s["name"], s.get("latest") or 0)
        words = ((version or {}).get("header") or {}).get("description", "").split()
        if name not in texts or version is None:
            continue
        age = (datetime.now(UTC) - datetime.strptime(version["published_at"], ISO).replace(tzinfo=UTC)).days
        if days and age > days:
            items.append({"name": name, "issue": "stale", "days": age})
        if len(words) < 6 or not re.search(r"(?i)\b(use|when|if)\b", " ".join(words)):
            items.append({"name": name, "issue": "vague_description"})
        if loads is not None and not loads.get(name):
            items.append({"name": name, "issue": "unused", "loads_90d": 0})
    if maybe and not _rules_only(ctx):
        items += _conflicts(ctx, p, texts, maybe[:MOST_PAIRS])
    return {"items": items, "checked": len(texts)}


def _conflicts(ctx: Context, p: Principal, texts: dict[str, str], pairs: list[tuple[str, str]]) -> list[dict]:
    _gate(ctx, p, "skill_quality")
    cap = ctx.cfg.intelligence_snippet_chars // 2
    ask = "Do the two skills in `state.pairs[%d]` give opposite instructions for the same task?"
    questions = {f"p{i}": Question("noul", ask % i, None,
                                   lambda a=a, b=b: h.yes(h.conflicting([texts[a], texts[b]])))
                 for i, (a, b) in enumerate(pairs)}
    state = _redact(json.dumps({"pairs": [[texts[a][:cap], texts[b][:cap]] for a, b in pairs]}))
    try:
        run = ctx.intelligence.engine._run("skill_quality", state, questions)
    except Exception:
        log.exception("skills: the conflict check failed")
        return []
    ctx.intelligence.engine._log("skill_quality", p, run, None, None, "accepted", [a for a, _ in pairs])
    if run.error or run.result.fallback:
        return []
    flag = ctx.cfg.intelligence_flag_threshold
    return [{"name": a, "issue": "conflict", "with": b, "likelihood": round(run.result.answers[f"p{i}"].value, 2)}
            for i, (a, b) in enumerate(pairs) if run.result.answers[f"p{i}"].value >= flag]


# Description helper

def describe(ctx: Context, p: Principal, org: str, name: str) -> dict:
    """A suggested description for a skill, from the chat model setting; it is never saved by itself."""
    _gate(ctx, p, "skill_describe", count=False)
    if not ctx.cfg.llm_upstream:
        return {"available": False, "suggestion": None, "words": 0}
    skill, row = _latest(ctx, org, name)
    if not _may_write(ctx, p, skill):
        raise ContextgwError("forbidden", "You may not change this skill.")
    _gate(ctx, p, "skill_describe")
    from contextgw.models import llm

    body = _redact(_text(ctx, org, row, "SKILL.md", ctx.cfg.intelligence_snippet_chars * 3))
    try:
        said = llm.chat(ctx.cfg, DESCRIBE, body, 120)
    except ContextgwError:
        raise ContextgwError("unavailable", "A description could not be made now. Try again later.") from None
    suggestion = " ".join(_redact(said).split())[:1024]
    per = max(ctx.cfg.intelligence_chars_per_token, 1)
    if ctx.tenancy.managed:
        ctx.intelligence.engine.spent(org, (len(DESCRIBE) + len(body) + len(suggestion)) // per)
    return {"available": True, "suggestion": suggestion, "words": len(suggestion.split())}


# Operations, routes and the agent tool

class ReviewReq(rq.Request):
    name: str
    version: int | None = Field(default=None, ge=1)


class NameReq(rq.Request):
    name: str


class RecommendReq(rq.Request):
    task: Annotated[str, Field(min_length=1, max_length=2000)]
    top_k: int = Field(default=3, ge=1, le=5)


@operation(ReviewReq)
def console_skills_review(ctx: Context, p, req: ReviewReq) -> dict:
    """Review one version of a skill for risks; admins and writers may ask."""
    ctx.require(p, "skills:publish")
    org = ctx.tenancy.org_of(p)
    skill, _ = _latest(ctx, org, req.name, req.version)
    if not _may_write(ctx, p, skill):
        raise ContextgwError("forbidden", "You may not change this skill.")
    _gate(ctx, p, "skill_review", count=False)
    return review(ctx, p, org, req.name, req.version, force=True)


@operation(rq.Empty)
def console_skills_quality(ctx: Context, p, req) -> dict:
    """The health check across the organization's skills; admin only."""
    ctx.require_admin(p)
    return quality(ctx, p, ctx.tenancy.org_of(p))


@operation(NameReq)
def console_skills_describe(ctx: Context, p, req: NameReq) -> dict:
    """A suggested description for a skill the caller may change."""
    ctx.require(p, "skills:publish")
    return describe(ctx, p, ctx.tenancy.org_of(p), req.name)


@operation(RecommendReq)
def skills_recommend(ctx: Context, p, req: RecommendReq) -> dict:
    """Skills that fit a task, among those the caller may load."""
    return recommend(ctx, p, req.task, req.top_k)


def mcp_tools(tool, call, mcp=None) -> None:
    @tool(annotations={"readOnlyHint": True, "openWorldHint": False}, description=(
        "Use when you have a task and do not know which skill fits: returns up to five skills you may load, each "
        "with a confidence, and an outcome (accepted, low_confidence or no_match). Then call get_skill."))
    def recommend_skills(task: Annotated[str, Field(description="What you are about to do, in a sentence or two")],
                         top_k: Annotated[int, Field(ge=1, le=5, description="How many skills to return")] = 3
                         ) -> dict:
        return call(skills_recommend, task=task, top_k=top_k)


def mount(app, ctx: Context, P) -> None:
    api = APIRouter(prefix="/cx/v1/admin/console/skills")

    @api.post("/quality")
    def run_quality(p: P):
        return console_skills_quality(ctx, p, {})

    @api.post("/recommend")
    def run_recommend(p: P, req: dict):
        return skills_recommend(ctx, p, req)

    @api.post("/{name}/review")
    def run_review(name: str, p: P, req: dict | None = None):
        return console_skills_review(ctx, p, {"name": name, "version": (req or {}).get("version")})

    @api.post("/{name}/describe")
    def run_describe(name: str, p: P):
        return console_skills_describe(ctx, p, {"name": name})

    app.include_router(api)
