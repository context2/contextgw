# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Intelligence beside retrieval: what each caller may see is decided first, the provider only ranks within it."""
import json
from collections import Counter

from contextgw.api.v1 import schemas as rq
from contextgw.core.model import ContextgwError, Principal
from contextgw.guardrails.content import guard
from contextgw.guardrails.identity import is_admin, permits
from contextgw.intelligence import heuristics as h
from contextgw.intelligence import policy as pol
from contextgw.intelligence.engine import Engine
from contextgw.intelligence.insights import Insights


class Intelligence:
    def __init__(self, ctx, engine: Engine | None = None):
        self.ctx = ctx
        self.engine = engine or Engine(ctx.cfg)
        self.insights = Insights(self.engine)
        self.engine.allows = self.refused_by
        self.engine.org_of = lambda p: ctx.tenancy.org_of(p)
        self.engine.spent = self.meter

    def refused_by(self, p: Principal, feature: str) -> str | None:
        """The name of the caller's plan when it turns this feature off; none when the plan allows it."""
        tenancy = self.ctx.tenancy
        if not tenancy.managed:
            return None
        plan = tenancy.plan_of(tenancy.org_of(p))
        features = plan.get("features") or {}
        switches = features.get("intelligence_features") or {}
        if features.get("intelligence") is False or switches.get(feature) is False:
            return plan.get("name") or plan.get("id") or "current"
        return None

    def meter(self, org: str | None, tokens: int) -> None:
        """Provider tokens a decision used, counted against the organization it was made for."""
        if org and self.ctx.tenancy.managed:
            self.ctx.tenancy.meter.add(org, intelligence_tokens=tokens)

    # Options the caller may use: always filtered before the provider sees any of them

    def _spaces(self, p: Principal, ids: list[str] | None = None) -> dict[str, str]:
        out = {}
        for sid in ids if ids is not None else self.ctx.readable(p):
            space = self.ctx.cfg.spaces[sid]
            out[sid] = " ".join([space.name, space.description, *space.topics]).strip()
        return out

    def _agents(self, p: Principal) -> dict[str, str]:
        out, listed = {}, {a["name"] for a in self.ctx.cfg.intelligence_agents}
        for agent in self.ctx.cfg.intelligence_agents:
            if agent.get("available", True) is False or not p.can(list(agent.get("visible_to") or ["*"])):
                continue
            out[agent["name"]] = " ".join([agent.get("description", ""), *agent.get("capabilities", [])]).strip()
        spaces, seen = self._spaces(p), {}
        for sid, space in self.ctx.spaces_of(p).items():  # an agent in a space's access list, described by its spaces
            for entry in (*space.read, *space.write):
                if isinstance(entry, str) and entry.startswith("agent:") and entry[6:] not in listed:
                    seen.setdefault(entry[6:], set()).add(sid)
        for name, ids in sorted(seen.items()):
            if ids & spaces.keys():  # never name an agent to a caller who sees none of its spaces
                out[name] = " ".join(f"{self.ctx.cfg.spaces[i].name} {self.ctx.cfg.spaces[i].description}"
                                     for i in sorted(ids)).strip()
        return out

    def _sources(self, p: Principal) -> dict[str, str]:
        out = {}
        for sid, text in self._spaces(p).items():
            kinds = {c.get("type", "") for c in self.ctx.cfg.spaces[sid].connectors}
            out[sid] = f"{text} {' '.join(sorted(kinds))}".strip()
        return out

    def _steps(self, p: Principal) -> dict[str, str]:
        """What the caller may do next: operations their token allows, and writes only where they may write."""
        writable = any(self.ctx._allows(p, sid, "write") for sid in self.ctx.cfg.spaces)
        return {op: why for op, why in self.ctx.cfg.intelligence_steps.items()
                if permits(p, op) and (writable or op not in ("ingest", "delete_document"))}

    def _affinity(self, p: Principal, query: str, spaces: list[str]) -> dict[str, float]:
        """Each space's share of a query's best keyword hits, from content the caller may read."""
        if not spaces:
            return {}
        top = self.ctx.cfg.intelligence_affinity_hits
        hits = self.ctx.store.search(query, None, spaces, self.ctx.grants(p), {}, top)
        total: dict[str, float] = {}
        for chunk, score in hits:
            total[chunk.space_id] = total.get(chunk.space_id, 0.0) + max(score, 0.0)
        whole = sum(total.values())
        return {sid: score / whole for sid, score in total.items()} if whole else {}

    def _redact(self, text: str, space_id: str | None = None) -> str:
        """Content leaves the gateway only after the space's guardrails, secrets redaction included."""
        chain = self.ctx.chain(space_id) if space_id in self.ctx.cfg.spaces else self.ctx.guardrails
        return guard(text, chain)[0]

    def _candidates(self, p: Principal, req: rq.ScoreRequest) -> list[dict]:
        found = [{"id": c.id, "text": self._redact(c.text, req.space)} for c in req.candidates]
        for doc in dict.fromkeys(req.document_ids):
            chunks = self.ctx.store.chunks(self.ctx.readable(p), self.ctx.grants(p), document_id=doc)
            if not chunks:
                raise ContextgwError("not_found", f"document '{doc}' not found")
            body = "\n".join(c.text for c in chunks[:self.ctx.cfg.intelligence_document_passages])
            found.append({"id": doc, "text": self._redact(body, chunks[0].space_id)})
        if not found:
            raise ContextgwError("invalid_request", "send candidates or document_ids")
        return found

    # Operations

    def route(self, p: Principal, req: rq.RouteRequest) -> dict:
        e = self.engine
        if req.kind == "agent":
            e.require("agent_routing", p)
            options, kind = self._agents(p), "agent_routing"
        elif req.kind == "tool":
            e.require("agent_routing", p)
            if not req.tools:
                raise ContextgwError("invalid_request", "send the tools to choose among as `tools`")
            options, kind = dict(req.tools), "agent_routing"
        elif req.kind == "source":
            e.require("federation", p)
            options, kind = self._sources(p), "source_selection"
        elif req.kind == "step":
            e.require("agent_routing", p)
            options, kind = self._steps(p), "agent_routing"
        else:
            e.require("context_discovery", p)
            options, kind = self._spaces(p), "context_routing"
        weights = self.ctx.cfg.intelligence_source_reliability if req.kind == "source" else None
        query = self._redact(req.query)
        if req.kind == "step" and req.history:
            query = f"{query}. Already done: {', '.join(req.history)}"
        signals = self._affinity(p, query, list(options)) if req.kind in ("space", "source") else None
        got = e.choose(kind, p, query, options, weights=weights, signals=signals)
        if req.kind == "space":
            e.note_spaces(p, [got["selected"]] if got["selected"] else [])
        return self._shape(req.kind, got)

    def _shape(self, kind: str, got: dict) -> dict:
        accepted = got["outcome"] == "accepted"
        ranked = [name for name, score in got["ranked"] if score >= got.get("minimum", 0)] if accepted else []
        if got["selected"] and got["selected"] not in ranked and accepted:
            ranked.insert(0, got["selected"])
        body = {"kind": kind, "selected": got["selected"] if accepted else None, "outcome": got["outcome"],
                "candidates": [{"id": n, "score": s} for n, s in got["ranked"]], "decision": got["decision"]}
        if kind == "source":
            body["selected_sources"] = ranked
        elif kind == "space":
            body["selected_spaces"] = ranked
        else:
            body["fallbacks"] = ranked[1:]
        if not accepted and got["outcome"] != "no_match":
            body["fallback"] = got.get("fallback")
        return body

    def classify(self, p: Principal, req: rq.ClassifyRequest) -> dict:
        e = self.engine
        if req.kind == "query":
            return self.route(p, rq.RouteRequest(query=req.text[:rq.MAX_QUERY]))
        if req.space_id:
            self.ctx._require_write(p, req.space_id)
        writable = [sid for sid in self.ctx.cfg.spaces if self.ctx._allows(p, sid, "write")]
        text = self._redact(req.text, req.space_id)
        return e.classify_document(p, req.space_id or "-", self._spaces(p, writable), req.document_id or "adhoc",
                                   req.title, text, self._affinity(p, text[:rq.MAX_QUERY], writable))

    def classify_ingest(self, p: Principal, req: rq.IngestRequest) -> dict | None:
        """On ingest: suggestions are recorded as metadata and in the review queue, and the space never changes."""
        if not self.engine.on("document_classification", p) or req.content_type == "text/csv":
            return None
        try:
            found = self.classify(p, rq.ClassifyRequest(kind="document", text=req.content[:rq.MAX_PASSAGE] or " ",
                                                        space_id=req.space_id, document_id=req.document_id,
                                                        title=req.title))
        except ContextgwError:
            return None  # a classifier that cannot answer never blocks an ingest
        got = found["result"]
        for key, value in (("suggested_category", got["category"]), ("keywords", got["metadata"]["keywords"]),
                           ("duplicate_of", got["duplicates"] or None)):
            if value and key not in req.metadata:
                req.metadata[key] = value
        return {"decision_id": found["decision_id"], "category": got["category"],
                "suggested_space": got["suggested_space"], "review_required": got["review_required"],
                "duplicates": got["duplicates"], "stale": got["stale"], "flags": got["flags"],
                **{k: got[k] for k in ("sensitivity", "suggested_trust", "team") if k in got}}

    def score(self, p: Principal, req: rq.ScoreRequest) -> dict:
        self.engine.require("retrieval_scoring", p)
        return self.engine.score(p, req.query, self._candidates(p, req), req.space)

    def evaluate(self, p: Principal, req: rq.ScoreRequest) -> dict:
        self.engine.require("evidence_validation", p)
        return self.engine.evaluate(p, req.query, self._candidates(p, req), req.space)

    def risk(self, p: Principal, req: rq.RiskRequest) -> dict:
        return self.engine.assess(p, self._redact(req.text), req.spaces)

    def discover(self, p: Principal, req: rq.DiscoverRequest) -> dict:
        """Choose the spaces for a query, search only those the caller may read, then check what came back."""
        e = self.engine
        e.require("context_discovery", p)
        routed = self.route(p, rq.RouteRequest(query=req.query))
        out = {"routing": {k: routed[k] for k in ("selected", "selected_spaces", "outcome", "candidates", "decision")},
               "results": [], "usage": {"tokens_returned": 0}}
        if routed["outcome"] != "accepted":
            out["reason"] = ("no registered space matches this query" if routed["outcome"] == "no_match"
                             else "not sure where this belongs: pick a space from the candidates and call search")
            return out
        plan, top_k = {}, req.top_k
        if e.on("query_intent", p):
            try:
                intent = self.insights.intent(p, self._redact(req.query))
                plan = intent["result"]["plan"]
                out["intent"] = {k: intent["result"][k] for k in ("intent", "band", "complexity", "plan")}
                top_k = top_k or plan.get("top_k")
            except ContextgwError:
                plan = {}  # a decision that cannot be made never stops a search
        found = self.ctx._search(p, rq.SearchRequest(query=req.query, spaces=routed["selected_spaces"], top_k=top_k,
                                                     token_budget=req.token_budget))
        results = found["results"]
        if results and e.on("retrieval_scoring", p):
            prefs = self._preferences(p, req) if req.personalize and e.on("personalization", p) else []
            scored = e.score(p, req.query, [{"id": r["chunk_id"], "text": self._redact(r["content"], r["space_id"])}
                                            for r in results], preferences=prefs)
            keep = set(scored["result"]["kept"])
            out["relevance"] = {"decision_id": scored["decision_id"], "dropped": scored["result"]["dropped"],
                                "outcome": scored["policy"]["outcome"]}
            results = [r for r in results if r["chunk_id"] in keep] or results
        if results and e.on("evidence_validation", p) and plan.get("evidence", True):
            checked = e.evaluate(p, req.query, [{"id": r["chunk_id"], "text": self._redact(r["content"], r["space_id"])}
                                                for r in results])
            out["evidence"] = {k: checked["result"][k] for k in ("evidence_sufficient", "conflict_detected",
                                                                 "recommended_action", "possible_injection")}
            out["evidence"]["decision_id"] = checked["decision_id"]
        out["results"], out["usage"] = results, found["usage"]
        return out

    # Auto discovery: an agent that searches without naming a space is routed first

    def auto_search(self, p: Principal, req: rq.SearchRequest) -> dict | None:
        """A search routed by the agent's discovery setting, or None when plain search applies."""
        e = self.engine
        if req.spaces is not None or not e.on("context_discovery", p):
            return None
        setting = e.discovery(p.agent)
        if setting["mode"] != "auto":
            return None
        options = self._spaces(p)
        if setting["spaces"]:
            options = {k: v for k, v in options.items() if k in setting["spaces"]}
        query = self._redact(req.query)
        try:
            got = e.choose("context_routing", p, query, options, scope=p.agent,
                           signals=self._affinity(p, query, list(options)))
        except ContextgwError:
            return None  # a decision that cannot be made never stops a search
        routed = self._shape("space", got)
        routing = {"selected": routed["selected"], "spaces": routed["selected_spaces"], "outcome": routed["outcome"],
                   "candidates": routed["candidates"], "confidence": got.get("confidence"),
                   "decision_id": (got.get("decision") or {}).get("decision_id")}
        on = {f: setting["features"].get(f, False) and (f == "next_steps" or e.on(f, p)) for f in setting["features"]}
        fallback = setting["fallback"]
        if routed["outcome"] == "accepted":
            spaces = routed["selected_spaces"]
        elif routed["outcome"] == "no_match":
            spaces = None
        elif fallback == "all":
            spaces, routing["outcome"] = list(options), "fallback_all"
        else:
            spaces = None
            if fallback == "none":
                routing["candidates"] = []
        out = {"results": [], "usage": {"tokens_returned": 0}, "routing": routing}
        limit = list(options) if setting["spaces"] else None  # what it may choose among, when that is narrowed
        if spaces is None:
            out["reason"] = ("no space matches this query" if routed["outcome"] == "no_match"
                             else "not sure where this belongs: pick a space and call search with `spaces`")
            self.retrieved(req.query, [], [])  # nothing was searched, so the search that found nothing is noted here
            return self._after(p, req, out, on, retry=routed["outcome"] == "no_match", limit=limit)
        top_k, plan = req.top_k, {}
        if on["query_intent"]:
            try:
                intent = self.insights.intent(p, query)
                plan = intent["result"]["plan"]
                out["intent"] = {k: intent["result"][k] for k in ("intent", "band", "complexity", "plan")}
                top_k = top_k or plan.get("top_k")
            except ContextgwError:
                plan = {}
        found = self.ctx._search(p, req.model_copy(update={"spaces": spaces, "top_k": top_k}))
        out["results"], out["usage"] = found["results"], found["usage"]
        return self._after(p, req, out, on, plan=plan, limit=limit)

    def _after(self, p: Principal, req: rq.SearchRequest, out: dict, on: dict, plan: dict | None = None,
               retry: bool = False, limit: list[str] | None = None) -> dict:
        """What follows a routed search: one retry with related terms, then relevance, evidence, risk and hints."""
        e, cfg = self.engine, self.ctx.cfg
        if not out["results"] and on["query_expansion"] and (retry or out["routing"]["spaces"]) and limit != []:
            try:
                terms = [t["term"] for t in self.expand(p, rq.ExpandRequest(query=req.query, spaces=limit))["terms"]]
            except ContextgwError:
                terms = []
            terms = terms[:cfg.intelligence_expand_retry_terms]
            if terms:
                found = self.ctx._search(p, req.model_copy(update={"query": f"{req.query} {' '.join(terms)}",
                                                                   "spaces": limit}))
                out["results"], out["usage"], out["expanded_with"] = found["results"], found["usage"], terms
                out.pop("reason", None)
        results = out["results"]
        text = lambda r: {"id": r["chunk_id"], "text": self._redact(r["content"], r["space_id"])}  # noqa: E731
        if results and on["retrieval_scoring"]:
            prefs = self._preferences(p, req) if on["personalization"] else []
            try:
                scored = e.score(p, req.query, [text(r) for r in results], preferences=prefs)
                keep = set(scored["result"]["kept"])
                out["relevance"] = {"decision_id": scored["decision_id"], "dropped": scored["result"]["dropped"],
                                    "outcome": scored["policy"]["outcome"]}
                results = [r for r in results if r["chunk_id"] in keep] or results
            except ContextgwError:
                pass
        if results and on["evidence_validation"] and (plan or {}).get("evidence", True):
            try:
                checked = e.evaluate(p, req.query, [text(r) for r in results])
                out["evidence"] = {k: checked["result"][k] for k in (
                    "evidence_sufficient", "conflict_detected", "recommended_action", "possible_injection")}
                out["evidence"]["decision_id"] = checked["decision_id"]
            except ContextgwError:
                pass
        if on["security_assessment"]:
            try:
                risk = e.assess(p, self._redact(req.query), list(out["routing"]["spaces"] or []))
                out["risk"] = {k: risk["result"][k] for k in ("risk", "signals", "advisory")}
            except ContextgwError:
                pass
        if on["next_steps"]:
            thin = out.get("evidence", {}).get("evidence_sufficient") is False
            hints = cfg.intelligence_discovery_hints.get("empty" if not results else "thin" if thin else "", [])
            if hints:
                out["hints"] = list(hints)
        out["results"] = results
        return out

    def _preferences(self, p: Principal, req: rq.DiscoverRequest) -> list[str]:
        """What the caller's own memories say, redacted: only the caller's, and only when asked for."""
        kept = self.ctx._results(self.ctx.memories.hits(p, req.query, 5), None)["results"]
        return [self._redact(r["content"]) for r in kept]

    def intent(self, p: Principal, req: rq.IntentRequest) -> dict:
        return self.insights.intent(p, self._redact(req.query))

    def expand(self, p: Principal, req: rq.ExpandRequest) -> dict:
        """Terms worth adding to a search, taken only from content the caller may read."""
        query = self._redact(req.query)
        spaces = self.ctx._scope(p, req.spaces)
        hits = self.ctx.store.search(query, None, spaces, self.ctx.grants(p), {},
                                     self.ctx.cfg.intelligence_affinity_hits) if spaces else []
        asked = set(h.words(query))
        seen = Counter(t for chunk, _ in hits for t in set(chunk.metadata.get("keywords") or []) if t not in asked)
        signals = {t: n / len(hits) for t, n in seen.most_common(self.ctx.cfg.intelligence_expand_terms)}
        return self.insights.expand(p, query, signals)

    def budget(self, p: Principal, req: rq.BudgetRequest) -> dict:
        return self.insights.budget(p, self._redact(req.query), self._candidates(p, req), req.token_budget)

    def freshness(self, p: Principal, req: rq.FreshnessRequest) -> dict:
        docs = []
        for doc in dict.fromkeys(req.document_ids):
            chunks = self.ctx.store.chunks(self.ctx.readable(p), self.ctx.grants(p), document_id=doc)
            if not chunks:
                raise ContextgwError("not_found", f"document '{doc}' not found")
            body = "\n".join(c.text for c in chunks[:self.ctx.cfg.intelligence_document_passages])
            docs.append({"id": doc, "updated": chunks[0].metadata.get("last_updated"),
                         "text": self._redact(body, chunks[0].space_id)})
        return self.insights.freshness(p, docs)

    def trust(self, p: Principal) -> dict:
        self.ctx.require_admin(p)
        spaces = [{"space_id": sid, "text": " ".join([s.name, s.description, *s.topics]), "trust": s.trust,
                   "documents": self.ctx.store.stats(sid, self.ctx.grants(p))[0]}
                  for sid, s in self.ctx.spaces_of(p).items()]
        return self.insights.trust(p, spaces)

    def gate(self, p: Principal, req: rq.GateRequest) -> dict:
        return self.insights.gate(p, req.tool, self._redact(json.dumps(req.arguments, default=str)))

    def guard(self, p: Principal, req: rq.GuardRequest) -> dict:
        chain = self.ctx.chain(req.space) if req.space in self.ctx.cfg.spaces else self.ctx.guardrails
        text, flags = guard(req.text, chain)
        return self.insights.opinion(p, text, list(flags))

    def judge(self, p: Principal, req: rq.JudgeRequest) -> dict:
        self.ctx.require_admin(p)
        cases = [{"query": c.query, "expected": c.expected,
                  "candidates": self._candidates(p, rq.ScoreRequest(query=c.query, candidates=c.candidates,
                                                                    document_ids=c.document_ids))} for c in req.cases]
        return self.insights.judge(p, cases)

    def consistency(self, p: Principal, req: rq.ConsistencyRequest) -> dict:
        self.ctx.require_admin(p)
        agents = req.kind == "agent"
        return self.insights.consistency(p, "agent_routing" if agents else "context_routing", self._redact(req.query),
                                         self._agents(p) if agents else self._spaces(p), req.runs)

    def tune(self, p: Principal, req: rq.TuneRequest) -> dict:
        self.ctx.require_admin(p)
        if req.decision_type not in pol.DEFAULTS:
            raise ContextgwError("invalid_request", f"unknown decision type '{req.decision_type}'")
        return self.insights.tune(p, req.decision_type)

    def gaps(self, p: Principal, req: rq.GapQuery) -> dict:
        self.ctx.require_admin(p)
        self.engine.require("knowledge_gaps", p)
        return {"gaps": self.engine.store.gaps(req.limit)}

    def rerank(self, p: Principal, query: str, hits: list) -> list:
        """The search order, rearranged by the provider's rating of each passage; unchanged if it cannot rate."""
        e = self.engine
        if not e.on("rerank", p) or len(hits) < 2:
            return hits
        batch = hits[:e.limit]
        try:
            got = e.score(p, query, [{"id": c.chunk_id, "text": self._redact(c.text, c.space_id)} for c, _ in batch],
                          feature="rerank")
        except ContextgwError:
            return hits
        if got["metadata"]["fallback"]:
            return hits
        rated = {s["id"]: s["score"] for s in got["result"]["scores"]}
        top = max(score for _, score in batch) or 1.0
        weight = self.ctx.cfg.intelligence_rerank_weight
        blended = [(c, (weight * rated.get(c.chunk_id, 0.0) + (1 - weight) * (score / top)) * top)
                   for c, score in batch]
        return sorted(blended, key=lambda hit: -hit[1]) + list(hits[len(batch):])

    def worth(self, p: Principal, text: str) -> bool:
        """Whether a message is worth keeping as a memory: the provider's view when curation is on, else the rule."""
        from contextgw.providers.memory import worth
        if not self.engine.on("memory_curation", p):
            return worth(text)
        try:
            return self.insights.curate(p, self._redact(text))
        except ContextgwError:
            return worth(text)

    # Administration

    def discovery(self, p: Principal, req: rq.AgentRef) -> dict:
        """How an agent finds content; an admin reads any agent's, an agent its own."""
        if req.agent != p.agent and not is_admin(p):
            raise ContextgwError("forbidden", "only an admin may read another agent's discovery setting")
        return {"agent": req.agent, "enabled": self.engine.enabled, **self.engine.discovery(req.agent)}

    def update_discovery(self, p: Principal, req: rq.DiscoveryUpdate) -> dict:
        self.ctx.require_admin(p)
        saved = self.engine.set_discovery(req.agent, req.model_dump(exclude={"agent"}, exclude_none=True), p.agent)
        return {"agent": req.agent, "enabled": self.engine.enabled, **saved}

    def decisions(self, p: Principal, req: rq.DecisionQuery) -> dict:
        agent = req.agent if is_admin(p) else p.agent
        if req.agent and req.agent != p.agent and not is_admin(p):
            raise ContextgwError("forbidden", "only an admin may read another agent's decisions")
        return {"decisions": self.engine.store.decisions(req.decision_type, agent, req.limit)}

    def usage(self, p: Principal) -> dict:
        return self.engine.store.usage(self.ctx.cfg.intelligence_price_per_million, None if is_admin(p) else p.agent)

    def policies(self, p: Principal) -> dict:
        out = self.engine.describe()
        if is_admin(p):
            out["versions"] = [{"version": v["version"], "at": v["at"], "by": v["by"]}
                               for v in self.engine.store.policy_versions()]
        return out

    def update_policies(self, p: Principal, req: rq.PolicyUpdate) -> dict:
        self.ctx.require_admin(p)
        version = self.engine.set_policies(req.policies, p.agent)
        return {"version": version["version"], "policies": version["policies"]}

    def update_features(self, p: Principal, req: rq.FeatureUpdate) -> dict:
        self.ctx.require_admin(p)
        return {"features": self.engine.set_features(req.features, p.agent)}

    def compare(self, p: Principal, req: rq.PolicyCompare) -> dict:
        self.ctx.require_admin(p)
        return self.engine.compare(req.a, req.b, req.decision_type)

    def reviews(self, p: Principal, req: rq.ReviewQuery) -> dict:
        self.ctx.require_admin(p)
        return {"reviews": self.engine.store.reviews(req.status)}

    def review(self, p: Principal, req: rq.ReviewAction) -> dict:
        """Approving records a person's agreement. Only `apply` on a lifecycle item acts, after a snapshot."""
        self.ctx.require_admin(p)
        pending = self.engine.store.review_items.get(req.review_id)
        if not pending or pending["status"] != "pending":
            raise ContextgwError("not_found", f"no pending review '{req.review_id}'")
        applied = None
        if req.apply:
            if req.action != "approve" or pending["decision_type"] != "lifecycle":
                raise ContextgwError("invalid_request", "only an approved lifecycle recommendation can be applied")
            applied = self._archive(p, pending["subject"])
        item = self.engine.store.resolve(req.review_id, "approved" if req.action == "approve" else "rejected",
                                         p.agent, req.note)
        return {**item, **({"applied": applied} if applied else {})}

    def _archive(self, p: Principal, subject: str) -> dict:
        """Snapshot the space so the document can be rolled back to, then remove it."""
        space_id, document_id = subject.split("/", 1)
        label = f"before removing {document_id}"
        self.ctx.admin_versions(p, {"space_id": space_id, "action": "snapshot", "label": label})
        self.ctx.delete_document(p, {"document_id": document_id})
        return {"snapshot": label, "removed": subject}

    def _documents(self, p: Principal, space_id: str | None, limit: int) -> list[dict]:
        """Documents of one space or all, as text the provider may see; an admin's read, so unscoped."""
        if space_id:
            self.ctx.space(p, space_id)
        docs: dict[tuple[str, str], dict] = {}
        passages = self.ctx.cfg.intelligence_document_passages
        for sid in [space_id] if space_id else list(self.ctx.spaces_of(p)):
            for c in self.ctx.store.chunks([sid], self.ctx.grants(p)):
                d = docs.setdefault((sid, c.document_id), {
                    "space_id": sid, "document_id": c.document_id, "text": "", "n": 0,
                    "title": (c.metadata.get("heading_path") or [None])[0], "updated": c.metadata.get("last_updated")})
                if d["n"] < passages:
                    d["text"] += self._redact(c.text, sid) + "\n"
                    d["n"] += 1
        return list(docs.values())[:limit]

    def lifecycle(self, p: Principal, req: rq.LifecycleRequest) -> dict:
        self.ctx.require_admin(p)
        self.engine.require("lifecycle", p)
        return self.engine.lifecycle(p, self._documents(p, req.space_id, req.limit))

    def contradictions(self, p: Principal, req: rq.LifecycleRequest) -> dict:
        self.ctx.require_admin(p)
        return self.insights.contradictions(p, self._documents(p, req.space_id, req.limit))

    def retrieved(self, query: str, spaces: list[str], results: list[dict]) -> None:
        """Count which documents searches return, and note the searches that found none."""
        e = self.engine
        if not e.enabled:
            return
        by_space: dict[str, set[str]] = {}
        for r in results:
            by_space.setdefault(r["space_id"], set()).add(r["document_id"])
        for sid, docs in by_space.items():
            e.store.note_retrieved(sid, docs)
        if not results and e.on("knowledge_gaps"):  # only a few of its terms are kept, never the query itself
            terms = [t for t, _ in Counter(h.words(query)).most_common(self.ctx.cfg.intelligence_gap_terms)]
            if terms:
                e.store.note_gap(terms, spaces, self.ctx.cfg.intelligence_gap_keep)

    def forget(self, space_id: str, document_id: str) -> None:
        if self.engine.enabled:
            self.engine.store.forget_document(space_id, document_id)
