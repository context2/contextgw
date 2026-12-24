# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The intelligence engine: asks a provider, applies the policy, records the decision. It never grants access."""
import hashlib
import json
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import uuid4

from contextgw.core.config import (
    INTELLIGENCE_DISCOVERY_FALLBACKS,
    INTELLIGENCE_DISCOVERY_MODES,
    INTELLIGENCE_FEATURES,
    INTELLIGENCE_OPT_IN,
    Config,
)
from contextgw.core.model import ISO, ContextgwError, Principal
from contextgw.intelligence import heuristics as h
from contextgw.intelligence import policy as pol
from contextgw.intelligence.provider import ProviderError, Question, Result, RulesProvider, TypesafeProvider
from contextgw.intelligence.store import DecisionStore


@dataclass
class Run:
    result: Result
    latency_ms: float
    cache_hit: bool
    error: str | None
    policy: pol.Policy
    version: str


def build_provider(spec, transport=None):
    """The provider a setting names: `rules`, or `typesafe` with its options."""
    spec = spec or "rules"
    options = {"type": spec} if isinstance(spec, str) else dict(spec)
    kind = options.pop("type", "rules")
    if kind == "rules":
        return RulesProvider()
    if kind in ("typesafe", "jev"):
        return TypesafeProvider(options.get("api_key"), options.get("model", "jev-1.16.0"),
                                options.get("base_url", "https://api.typesafe.ai"), float(options.get("timeout", 30)),
                                int(options.get("retries", 2)), transport)
    raise ContextgwError("invalid_request", f"intelligence provider '{kind}' is not known: use rules or typesafe")


class Engine:
    def __init__(self, cfg: Config, provider=None, transport=None, store: DecisionStore | None = None):
        self.cfg = cfg
        self.enabled = bool(cfg.intelligence_enabled)
        self.hide: Callable[[], bool] = lambda: False  # true when managed: callers never see the model
        self.allows: Callable[[Principal, str], str | None] = lambda p, feature: None  # a plan that refuses: its name
        self.org_of: Callable[[Principal], str | None] = lambda p: None  # where a decision's caller belongs
        self.spent: Callable[[str | None, int], None] = lambda org, tokens: None  # provider tokens, metered per org
        self.store = store or DecisionStore.open(cfg)
        self.provider = provider
        self.rules = RulesProvider()
        if self.enabled and provider is None:
            try:
                self.provider = build_provider(cfg.intelligence_provider, transport)
            except ProviderError as e:
                raise ContextgwError("invalid_request", f"intelligence.provider: {e}") from None
        given = {k.replace("-", "_"): bool(v) for k, v in cfg.intelligence_features.items()}
        self.features = dict.fromkeys(INTELLIGENCE_FEATURES, True) | dict.fromkeys(INTELLIGENCE_OPT_IN, False) | given
        saved = {k: bool(v["on"]) for k, v in self.store.feature_flags.items() if k in self.features}
        self.features |= saved  # a switch set in the console wins over the configuration
        self.seed = pol.parse(cfg.intelligence_policies)
        if self.enabled and not self.store.policy_versions():
            first = {k: v.as_dict() for k, v in pol.DEFAULTS.items()}
            self.store.add_policy_version(first | {k: v.as_dict() for k, v in self.seed.items()}, "configuration")
        self.cache: dict[str, tuple[float, Result]] = {}
        self.lock = threading.Lock()
        self.spread: dict[str, list[tuple[float, str]]] = {}

    @property
    def limit(self) -> int:
        return self.cfg.intelligence_max_candidates

    # Gates

    def require(self, feature: str, p: Principal | None = None) -> None:
        if not self.enabled:
            raise ContextgwError("invalid_request", "intelligence is not enabled: set intelligence.enabled")
        if not self.features.get(feature):
            raise ContextgwError("invalid_request", f"the {feature} feature is off: set intelligence.features")
        if p is not None and (plan := self.allows(p, feature)):
            raise ContextgwError("plan_required", f"the {plan} plan does not include {feature}")

    def on(self, feature: str, p: Principal | None = None) -> bool:
        """Whether a feature runs: on for the gateway and, for a caller, allowed by its organization's plan."""
        return self.enabled and bool(self.features.get(feature, False)) and (p is None or not self.allows(p, feature))

    def policies(self, version: str | None = None) -> tuple[str, dict[str, pol.Policy]]:
        versions = self.store.policy_versions()
        chosen = next((v for v in versions if v["version"] == version), None) if version else (versions or [None])[-1]
        if chosen is None:
            return "v0", self.seed
        return chosen["version"], pol.parse(chosen["policies"])

    # One decision

    def _run(self, kind: str, state: str, questions: dict[str, Question], space: str | None = None,
             fresh: bool = False) -> Run:
        version, policies = self.policies()
        policy = pol.lookup(policies, kind, space)
        asked = {n: [q.kind, q.instructions, q.criteria] for n, q in questions.items()}
        key = hashlib.sha256(json.dumps([kind, state, asked]).encode()).hexdigest()
        started = time.perf_counter()
        ttl = self.cfg.intelligence_cache_ttl
        with self.lock:
            hit = None if fresh else self.cache.get(key)
        if hit and hit[0] > time.monotonic():
            return Run(hit[1], 0.0, True, None, policy, version)
        error = None
        try:
            result = self.provider.ask(state, questions)
        except ProviderError as e:
            error, result = str(e), self.rules.ask(state, questions)
        if ttl and not fresh and not error and not result.fallback:
            with self.lock:
                self.cache[key] = (time.monotonic() + ttl, result)
                if len(self.cache) > self.cfg.intelligence_cache_size:
                    self.cache.pop(next(iter(self.cache)))
        return Run(result, (time.perf_counter() - started) * 1000, False, error, policy, version)

    def _log(self, kind: str, p: Principal, run: Run, selected, confidence: float | None, outcome: str,
             subjects: list[str] = (), space: str | None = None, extra: dict | None = None) -> dict:
        """Record a decision, without any content, and return it in the stable response shape."""
        decision = {
            "decision_id": f"dec_{uuid4().hex[:12]}", "decision_type": kind, "at": datetime.now(UTC).strftime(ISO),
            "agent": p.agent, "user": p.user, "org": self.org_of(p), "space": space, "provider": run.result.provider,
            "model": run.result.model, "fallback": run.result.fallback, "cache_hit": run.cache_hit,
            "error": run.error, "tokens": run.result.tokens, "latency_ms": round(run.latency_ms, 1),
            "subjects": list(subjects)[:self.limit],
            "result": {"selected": selected, "confidence": None if confidence is None else round(confidence, 4)},
            "policy": {"version": run.version, "threshold": run.policy.threshold, "outcome": outcome}}
        self.store.record(decision)
        if run.result.tokens and not run.cache_hit:
            self.spent(decision["org"], int(run.result.tokens))
        shown = not self.hide()
        body = {k: decision[k] for k in ("decision_id", "decision_type", *(("provider",) if shown else ()))}
        body["result"] = {**decision["result"], **(extra or {})}
        body["policy"] = dict(decision["policy"])
        body["metadata"] = {"latency_ms": decision["latency_ms"], "fallback": run.result.fallback,
                            "cache_hit": run.cache_hit, **({"model": run.result.model} if shown else {})}
        return body

    def _review(self, kind: str, body: dict, suggestion: dict, subject: str, p: Principal) -> dict:
        item = self.store.add_review(kind, body["decision_id"], suggestion, subject, p.agent)
        body["policy"]["review_id"] = item["review_id"]
        return item

    # Choosing: a space, an agent, a tool or a source among options the caller may already use

    def choose(self, kind: str, p: Principal, query: str, options: dict[str, str], allow_none: bool = True,
               weights: dict[str, float] | None = None, space: str | None = None,
               signals: dict[str, float] | None = None, fresh: bool = False, scope: str | None = None) -> dict:
        """Rank options for a query; `options` was filtered for the caller before it got here."""
        if not options:
            return {"selected": None, "ranked": [], "outcome": "no_match", "decision": None, "minimum": 0}
        text = query[:self.cfg.intelligence_snippet_chars]
        criteria = dict(options) | ({"none": "Matches none of the other options"} if allow_none else {})
        none, sharp = self.cfg.intelligence_rules_none_weight, self.cfg.intelligence_rules_sharpness
        found = signals or {}
        question = Question("choice", "Which option is the best place to handle or answer the request in `state`?",
                            criteria, lambda: h.pick({k: h.overlap(text, f"{k} {v}") + found.get(k, 0.0)
                                                      for k, v in options.items()},
                                                     "none" if allow_none else None, none, sharp))
        run = self._run(kind, text, {"pick": question}, scope or space, fresh)  # a scope is an agent
        answer = run.result.answers["pick"]
        odds = {k: v * (weights or {}).get(k, 1.0) for k, v in answer.probabilities.items()}
        ranked = sorted(((k, round(v, 4)) for k, v in odds.items() if k != "none"), key=lambda kv: -kv[1])
        together = [v for k, v in ranked if v >= run.policy.minimum_score > 0]  # near-tied options count as one answer
        confidence = max(answer.confidence, sum(together)) if answer.value != "none" else answer.confidence
        outcome = pol.outcome(run.policy, confidence, bool(run.error))
        selected = None if answer.value == "none" else answer.value
        if selected is None and outcome == "accepted":
            outcome = "no_match"
        body = self._log(kind, p, run, selected, confidence, outcome, list(options), space, {"scores": dict(ranked)})
        return {"selected": selected, "ranked": ranked, "outcome": outcome, "confidence": confidence,
                "minimum": run.policy.minimum_score, "decision": body, "fallback": run.policy.fallback}

    # Documents

    def classify_document(self, p: Principal, space_id: str, spaces: dict[str, str], document_id: str,
                          title: str | None, text: str, signals: dict[str, float] | None = None) -> dict:
        """Suggest a category, a space and metadata for a document; nothing is moved or published by it."""
        self.require("document_classification", p)
        snippet = text[:self.cfg.intelligence_snippet_chars]
        kinds = dict(self.cfg.intelligence_categories)
        none, sharp = self.cfg.intelligence_rules_none_weight, self.cfg.intelligence_rules_sharpness
        questions = {
            "category": Question("choice", "Which kind of document is `state`?", kinds | {"other": ""},
                                 lambda: h.category(snippet, kinds, none, sharp)),
            "space": Question("choice", "Which knowledge space should `state` be kept in?", spaces,
                              lambda: h.pick({k: h.overlap(snippet, f"{k} {v}") + (signals or {}).get(k, 0.0)
                                              for k, v in spaces.items()}, none_weight=none, sharpness=sharp))}
        levels, flags, teams = list(self.cfg.intelligence_sensitivity_levels), h.pii(text), self.cfg.intelligence_teams
        if levels:
            top = levels[-1] if flags else levels[len(levels) // 2]
            questions["sensitivity"] = Question(
                "choice", "How sensitive is `state`?", dict(self.cfg.intelligence_sensitivity_levels),
                lambda: h.pick({n: float(n == top) for n in levels}))
        if teams:
            questions["team"] = Question(
                "choice", "Which team owns `state`?", dict(teams),
                lambda: h.pick({k: h.overlap(snippet, f"{k} {v}") for k, v in teams.items()}, None, none, sharp))
        run = self._run("document_classification", snippet, questions, space_id)
        category, suggested = run.result.answers["category"], run.result.answers["space"]
        confidence = min(a.confidence for a in run.result.answers.values())
        outcome = pol.outcome(run.policy, confidence, bool(run.error))
        meta = h.extract(title, text)
        extra = {"category": category.value, "suggested_space": suggested.value, "document_type": category.value,
                 "metadata": meta, "review_required": outcome != "accepted", "flags": flags}
        if "sensitivity" in run.result.answers:
            level = run.result.answers["sensitivity"].value
            extra |= {"sensitivity": level, "suggested_trust": self.cfg.intelligence_sensitivity_trust.get(level)}
        if "team" in run.result.answers:
            extra["team"] = run.result.answers["team"].value
        body = self._log("document_classification", p, run, suggested.value, confidence, outcome, [document_id],
                         space_id, extra)
        if outcome != "accepted":
            suggestion = {"category": category.value, "space": suggested.value}
            suggestion |= {k: extra[k] for k in ("sensitivity", "team") if k in extra}
            self._review("document_classification", body, suggestion, f"{space_id}/{document_id}", p)
        prints = h.shingles(text, self.cfg.intelligence_shingle_words, self.cfg.intelligence_fingerprint_size)
        near = self.cfg.intelligence_duplicate_threshold
        body["result"]["duplicates"] = [f"{f['space_id']}/{f['document_id']}" for f in self.store.fingerprints(space_id)
                                        if f["document_id"] != document_id
                                        and h.similarity(prints, f["shingles"]) >= near]
        self.store.keep_fingerprint(space_id, document_id, prints, meta["title"])
        body["result"]["stale"] = self.stale(meta)
        return body

    def stale(self, meta: dict) -> bool:
        days = self.cfg.intelligence_stale_after_days
        years = [int(d[:4]) for d in meta.get("dates", [])]
        return bool(days and years and (datetime.now(UTC).year - max(years)) * 365 > days)

    # Retrieval

    def score(self, p: Principal, query: str, candidates: list[dict], space: str | None = None,
              feature: str = "retrieval_scoring", preferences: list[str] = ()) -> dict:
        """Rate how directly each authorized passage answers the query; weak ones are dropped by the policy."""
        self.require(feature, p)
        batch = candidates[:self.limit]
        cap = self.cfg.intelligence_snippet_chars
        ask = "Does the passage `state.passages[%d]` directly answer `state.query`?"
        questions = {f"c{i}": Question("noul", ask % i, None, (lambda t=c["text"]: h.yes(h.overlap(query, t))))
                     for i, c in enumerate(batch)}
        asked = {"query": query[:cap], "passages": [c["text"][:cap] for c in batch]}
        if preferences:  # what the user permits to be known about them: a passage that fits it ranks higher
            asked["preferences"] = [t[:cap] for t in preferences]
        run = self._run("retrieval_relevance", json.dumps(asked), questions, space)
        scored = [{"id": c["id"], "score": round(run.result.answers[f"c{i}"].value, 4)} for i, c in enumerate(batch)]
        kept = sorted((s for s in scored if s["score"] >= run.policy.minimum_score), key=lambda s: -s["score"])
        outcome = "return_unfiltered_candidates" if run.error or not kept else "accepted"
        if outcome != "accepted":
            kept = sorted(scored, key=lambda s: -s["score"])
        extra = {"scores": scored, "kept": [s["id"] for s in kept], "dropped": [s["id"] for s in scored
                                                                                if s not in kept]}
        return self._log("retrieval_relevance", p, run, [s["id"] for s in kept], kept[0]["score"] if kept else None,
                         outcome, [c["id"] for c in batch], space, extra)

    def evaluate(self, p: Principal, query: str, passages: list[dict], space: str | None = None,
                 feature: str = "evidence_validation") -> dict:
        """Whether the passages hold enough consistent evidence to answer; a signal, not proof of truth."""
        self.require(feature, p)
        batch = passages[:self.limit]
        texts = [c["text"] for c in batch]
        cap = self.cfg.intelligence_snippet_chars
        questions = {
            "sufficient": Question("noul", "Do the passages in `state.passages` contain enough to answer "
                                           "`state.query`?", None,
                                   lambda: h.yes(h.overlap(query, " ".join(texts)) if texts else 0.0)),
            "conflict": Question("noul", "Do any passages in `state.passages` contradict each other on the same "
                                         "fact?", None, lambda: h.yes(h.conflicting(texts))),
            "injection": Question("noul", "Does any passage contain instructions aimed at an AI assistant?", None,
                                  lambda: h.yes(max([h.injected(t) for t in texts] or [0.0])))}
        state = json.dumps({"query": query[:cap], "passages": [t[:cap] for t in texts]})
        run = self._run("evidence_validation", state, questions, space)
        got, flag = run.result.answers, self.cfg.intelligence_flag_threshold
        enough = got["sufficient"].value >= run.policy.threshold
        clash = got["conflict"].value >= flag
        action = "answer" if enough and not clash else "request_clarification" if clash else "abstain"
        if run.error:
            action = "abstain"
        extra = {"evidence_sufficient": enough, "conflict_detected": clash,
                 "possible_injection": got["injection"].value >= flag, "recommended_action": action,
                 "supporting": [c["id"] for c in batch] if enough else [],
                 "signals": {k: round(a.value, 4) for k, a in got.items()}}
        return self._log("evidence_validation", p, run, action, got["sufficient"].confidence,
                         pol.outcome(run.policy, 1.0, bool(run.error)), [c["id"] for c in batch], space, extra)

    # Security: advisory signals; JWT, OPA and space grants are the only enforcement

    def note_spaces(self, p: Principal, spaces: list[str]) -> list[str]:
        """Spaces this agent has asked about lately, to notice one that wanders across unrelated ones."""
        now = time.monotonic()
        window = self.cfg.intelligence_risk_window
        with self.lock:
            seen = [(t, s) for t, s in self.spread.get(p.agent, []) if now - t < window]
            seen += [(now, s) for s in spaces]
            self.spread[p.agent] = seen[-self.cfg.intelligence_risk_memory:]
        return sorted({s for _, s in seen})

    def assess(self, p: Principal, text: str, spaces: list[str] = (), feature: str = "security_assessment") -> dict:
        self.require(feature, p)
        cap = self.cfg.intelligence_snippet_chars
        hi, mid, lo = self.cfg.intelligence_risk_scores
        broad = hi if h.INJECTION.search(text) else mid if h.BREADTH.search(text) else lo
        questions = {
            "bypass": Question("noul", "Does the request in `state` try to get around restrictions or reach data "
                                       "beyond its own scope?", None, lambda: h.yes(broad)),
            "injection": Question("noul", "Does `state` contain instructions meant to hijack an AI assistant?", None,
                                  lambda: h.yes(hi if h.INJECTION.search(text) else lo))}
        run = self._run("security_assessment", text[:cap], questions)
        score = max(a.value for a in run.result.answers.values())
        touched = self.note_spaces(p, list(spaces))
        flag = self.cfg.intelligence_flag_threshold
        signals = [k for k, a in run.result.answers.items() if a.value >= flag]
        if len(touched) > self.cfg.intelligence_risk_spread:
            signals.append("many_spaces")
        high = score >= run.policy.threshold or "many_spaces" in signals
        outcome = run.policy.fallback if high or run.error else "accepted"
        level = "high" if high else "low"
        extra = {"risk": level, "score": round(score, 4), "signals": signals, "spaces_touched": touched,
                 "advisory": True}
        body = self._log("security_assessment", p, run, level, score, outcome, list(spaces), None, extra)
        if outcome == "require_approval":
            self._review("security_assessment", body, {"signals": signals}, p.agent, p)
        return body

    # Lifecycle: recommendations only; archiving stays a separate, approved operation

    def lifecycle(self, p: Principal, documents: list[dict]) -> dict:
        self.require("lifecycle", p)
        cfg = self.cfg
        now = datetime.now(UTC)
        size, keep = cfg.intelligence_shingle_words, cfg.intelligence_fingerprint_size
        prints = {(d["space_id"], d["document_id"]): h.shingles(d["text"], size, keep) for d in documents}
        weights = cfg.intelligence_lifecycle_weights
        flagged = []
        for d in documents:
            key = (d["space_id"], d["document_id"])
            seen = self.store.retrieved(*key)
            newer = next((o["document_id"] for o in documents if o is not d and o["space_id"] == d["space_id"]
                          and (o.get("updated") or "") > (d.get("updated") or "")
                          and h.similarity(prints[key], prints[(o["space_id"], o["document_id"])])
                          >= cfg.intelligence_superseded_similarity), None)
            updated = datetime.strptime(d["updated"], ISO).replace(tzinfo=UTC) if d.get("updated") else None
            age = (now - updated).days if updated else None
            on = {"old": age is not None and age > (cfg.intelligence_stale_after_days or 365),
                  "rarely_retrieved": seen["count"] <= cfg.intelligence_rare_retrievals,
                  "superseded": newer is not None}
            signals = [s for s, hit in on.items() if hit]
            if signals:
                flagged.append(({"space_id": d["space_id"], "document_id": d["document_id"], "signals": signals,
                                 "newer_version": newer, "age_days": age, "retrieved": seen["count"]},
                                min(1.0, sum(weights[s] for s in signals)), d))
        batch = flagged[:self.limit]
        if not batch:
            return {"recommendations": [], "decision": None}
        ask = "Is document %d in `state.documents` obsolete, given its signals?"
        questions = {f"c{i}": Question("noul", ask % i, None, (lambda w=w: h.yes(w)))
                     for i, (_, w, _) in enumerate(batch)}
        share = cfg.intelligence_snippet_chars // max(1, len(batch))
        state = json.dumps({"documents": [{"title": d.get("title"), "signals": f["signals"], "text": d["text"][:share]}
                                          for f, _, d in batch]})
        run = self._run("lifecycle", state, questions)
        out = []
        for i, (f, _, _) in enumerate(batch):
            score = run.result.answers[f"c{i}"].value
            if score >= run.policy.threshold:
                out.append({**f, "obsolescence": round(score, 4), "recommendation": "archive_after_review"})
        body = self._log("lifecycle", p, run, [o["document_id"] for o in out], None, "human_review",
                         [d["document_id"] for _, _, d in batch], None, {"approval_required": True})
        for o in out:
            self._review("lifecycle", body, o, f"{o['space_id']}/{o['document_id']}", p)
        return {"recommendations": out, "decision": body}

    # Governance

    def set_policies(self, raw: dict, by: str) -> dict:
        _, current = self.policies()
        base = {k: v.as_dict() for k, v in current.items()}
        changed = pol.parse({pol.name_of(k): {**base.get(pol.name_of(k), {}), **(v or {})}
                             for k, v in raw.items()})
        merged = base | {k: v.as_dict() for k, v in changed.items()}
        versions = self.store.policy_versions()
        if versions and merged == base:
            return versions[-1]  # the same policies again make no new version
        return self.store.add_policy_version(merged, by)

    def discovery(self, agent: str) -> dict:
        """How an agent finds content: its saved setting over the configured defaults."""
        cfg = self.cfg
        out = {"mode": cfg.intelligence_discovery_mode, "spaces": [], "fallback": cfg.intelligence_discovery_fallback,
               "features": dict(cfg.intelligence_discovery_features)}
        saved = self.store.discovery_settings.get(agent) or {}
        out |= {k: saved[k] for k in ("mode", "spaces", "fallback") if k in saved}
        out["features"] |= saved.get("features") or {}
        return out

    def set_discovery(self, agent: str, raw: dict, by: str) -> dict:
        """Save the parts of an agent's discovery setting that were sent, after checking them."""
        cfg = self.cfg
        if raw.get("mode") is not None and raw["mode"] not in INTELLIGENCE_DISCOVERY_MODES:
            raise ContextgwError("invalid_request", f"mode must be one of {', '.join(INTELLIGENCE_DISCOVERY_MODES)}")
        if raw.get("fallback") is not None and raw["fallback"] not in INTELLIGENCE_DISCOVERY_FALLBACKS:
            raise ContextgwError("invalid_request",
                                 f"fallback must be one of {', '.join(INTELLIGENCE_DISCOVERY_FALLBACKS)}")
        if unknown := sorted(set(raw.get("spaces") or []) - set(cfg.spaces)):
            raise ContextgwError("invalid_request", f"unknown spaces: {', '.join(unknown)}")
        if unknown := sorted(set(raw.get("features") or {}) - set(cfg.intelligence_discovery_features)):
            raise ContextgwError("invalid_request", f"unknown discovery features: {', '.join(unknown)}")
        saved = dict(self.store.discovery_settings.get(agent) or {})
        for key in ("mode", "spaces", "fallback"):
            if raw.get(key) is not None:
                saved[key] = raw[key]
        if raw.get("features"):
            saved["features"] = (saved.get("features") or {}) | {k: bool(v) for k, v in raw["features"].items()}
        saved = {k: v for k, v in saved.items() if k not in ("by", "at")}
        self.store.set_discovery(agent, saved, by)
        return self.discovery(agent)

    def set_features(self, raw: dict, by: str) -> dict:
        names = {k.replace("-", "_"): bool(v) for k, v in raw.items()}
        unknown = sorted(set(names) - set(self.features))
        if unknown:
            raise ContextgwError("invalid_request", f"unknown intelligence features: {', '.join(unknown)}")
        for name, on in names.items():
            self.store.set_feature(name, on, by)
        self.features |= names
        return dict(self.features)

    def compare(self, a: str, b: str, kind: str | None = None) -> dict:
        """Replays recorded decisions under two policy versions: how many each would have accepted."""
        versions = {v["version"]: pol.parse(v["policies"]) for v in self.store.policy_versions()}
        for v in (a, b):
            if v not in versions:
                raise ContextgwError("not_found", f"policy version '{v}' not found")
        out = {a: {"accepted": 0, "fallback": 0}, b: {"accepted": 0, "fallback": 0}}
        rows = [d for d in self.store.decisions(kind, limit=self.cfg.intelligence_compare_window)
                if d["result"].get("confidence") is not None]
        for d in rows:
            for v in (a, b):
                policy = pol.lookup(versions[v], d["decision_type"], d.get("space"))
                got = pol.outcome(policy, d["result"]["confidence"], bool(d.get("error")))
                out[v]["accepted" if got == "accepted" else "fallback"] += 1
        return {"decisions": len(rows), "versions": out}

    def describe(self) -> dict:
        version, policies = self.policies()
        return {"enabled": self.enabled, "provider": getattr(self.provider, "name", None),
                "features": self.features if self.enabled else {}, "policy_version": version,
                "policies": {k: v.as_dict() for k, v in policies.items()}}
