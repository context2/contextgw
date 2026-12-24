# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Insights for a playground search: where the question was routed and why, each decision, what was held back."""

from contextlib import suppress

from contextgw.core.model import Principal
from contextgw.guardrails.identity import is_admin
from contextgw.intelligence import heuristics as h
from contextgw.intelligence.engine import Engine
from contextgw.intelligence.provider import RulesProvider
from contextgw.services.context import Context

FEATURE = "playground_insights"
HIGH, MEDIUM = 0.85, 0.6
SHOWN_SPACES = 3
HELD_POOL = 50


class _Unrecorded:
    """The store of an engine that keeps no history: a gateway with intelligence off still answers by rules."""

    feature_flags: dict = {}

    def policy_versions(self) -> list:
        return []

    def add_policy_version(self, policies: dict, by: str) -> dict:
        return {}

    def record(self, decision: dict) -> None:
        return None


def word(score: float | None) -> str:
    """A confidence as a word; the raw figure is never shown."""
    return "Low" if score is None or score < MEDIUM else "High" if score >= HIGH else "Medium"


def _rules_engine(ctx: Context) -> Engine:
    engine = Engine(ctx.cfg, provider=RulesProvider(), store=_Unrecorded())
    engine.enabled = True
    return engine


def _names(ctx: Context, ids: list[str]) -> str:
    return ", ".join(ctx.cfg.spaces[i].name or i for i in ids)


def _reason(ctx: Context, sid: str, query: str, share: float) -> str:
    space = ctx.cfg.spaces[sid]
    about = set(h.words(" ".join([space.name, space.description, *space.topics])))
    shared = [t for t in dict.fromkeys(h.words(query)) if t in about]
    if shared:
        return f"Its description mentions {', '.join(shared[:3])}."
    if share > 0:
        return "It holds the closest passages for this question."
    return "It is the nearest match among the spaces you can read."


def _held_back(ctx: Context, who: Principal, query: str) -> int:
    """Passages that match the question in spaces of the caller's organization but that its access rules hide."""
    if is_admin(who):
        return 0
    with suppress(Exception):  # a count that cannot be made is left out, never an error
        every = ctx.store.search(query, None, list(ctx.spaces_of(who)), [], {}, HELD_POOL)
        seen = ctx.store.search(query, None, ctx.readable(who), who.sets(), {}, HELD_POOL)
        return len({c.chunk_id for c, _ in every} - {c.chunk_id for c, _ in seen})
    return 0


def _compute(ctx: Context, e: Engine, who: Principal, query: str, results: list[dict], searched: list[str]) -> dict:
    intel = ctx.intelligence
    text = intel._redact(query)
    options = intel._spaces(who)
    decisions: list[dict] = []
    fallback = False
    routing: list[dict] = []
    if options:
        share = intel._affinity(who, text, list(options))
        got = e.choose("context_routing", who, text, options, signals=share)
        fallback = fallback or bool((got["decision"] or {}).get("metadata", {}).get("fallback"))
        pool = [(sid, s) for sid, s in got["ranked"] if s >= got.get("minimum", 0)] or got["ranked"]
        for sid, score in pool[:SHOWN_SPACES]:
            routing.append({"space": sid, "name": ctx.cfg.spaces[sid].name or sid, "fit": word(score),
                            "reason": _reason(ctx, sid, text, share.get(sid, 0.0)),
                            "searched": sid in searched})
        top = [r["name"] for r in routing[:1]]
        said = (f"Best fit is {top[0]}." if got["outcome"] == "accepted" and top
                else "No space clearly fits this question." if got["outcome"] == "no_match"
                else "Several spaces fit about equally.")
        decisions.append({"policy": "Where to search", "confidence": word(got.get("confidence")), "summary": said})
    if results:
        passages = [intel._passage(r) for r in results]
        rated = e.score(who, text, passages, feature=FEATURE)
        fallback = fallback or bool(rated["metadata"]["fallback"])
        kept, dropped = len(rated["result"]["kept"]), len(rated["result"]["dropped"])
        said = f"{kept} of {kept + dropped} passages answer the question directly."
        decisions.append({"policy": "Passage relevance", "confidence": word(rated["result"].get("confidence")),
                          "summary": said + (f" {dropped} look unrelated." if dropped else "")})
        checked = e.evaluate(who, text, passages, feature=FEATURE)
        fallback = fallback or bool(checked["metadata"]["fallback"])
        got = checked["result"]
        said = ("The passages disagree with each other." if got["conflict_detected"]
                else "The passages hold enough to answer." if got["evidence_sufficient"]
                else "The passages may not be enough to answer fully.")
        if got["possible_injection"]:
            said += " Some text tries to instruct an assistant."
        decisions.append({"policy": "Enough evidence", "confidence": word(got.get("confidence")), "summary": said})
    risk = e.assess(who, text, [], feature=FEATURE)
    fallback = fallback or bool(risk["metadata"]["fallback"])
    high = risk["result"]["risk"] == "high"
    score = risk["result"]["score"]
    decisions.append({"policy": "Request safety", "confidence": word(score if high else 1 - score),
                      "summary": "This question looks broad or risky." if high else "Nothing unusual here."})
    return {"available": True, "title": "Basic insights" if fallback else "Insights", "routing": routing,
            "decisions": decisions, "held_back": _held_back(ctx, who, query)}


def insights(ctx: Context, who: Principal, query: str, results: list[dict], searched: list[str] | None) -> dict:
    """What the playground shows under a search; it always answers, by rules when the provider cannot."""
    e = ctx.intelligence.engine
    if ctx.intelligence.refused_by(who, FEATURE) or (e.enabled and e.features.get(FEATURE) is False):
        return {"available": False, "title": "Insights", "message": "Insights are switched off."}
    ran = searched or sorted({r["space_id"] for r in results})
    for engine in (e if e.enabled else _rules_engine(ctx), _rules_engine(ctx)):
        try:
            return _compute(ctx, engine, who, query, results, ran)
        except Exception:  # the panel falls back to rules, then to a plain note
            continue
    return {"available": False, "title": "Insights", "message": "Insights could not be read for this search."}
