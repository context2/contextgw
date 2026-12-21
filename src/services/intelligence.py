# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Intelligence beside retrieval: what each caller may see is decided first, the provider only ranks within it."""
from contextgw.api.v1 import schemas as rq
from contextgw.core.model import ContextgwError, Principal
from contextgw.guardrails.content import guard
from contextgw.guardrails.identity import is_admin
from contextgw.intelligence.engine import Engine


class Intelligence:
    def __init__(self, ctx, engine: Engine | None = None):
        self.ctx = ctx
        self.engine = engine or Engine(ctx.cfg)

    # Options the caller may use: always filtered before the provider sees any of them

    def _spaces(self, p: Principal, ids: list[str] | None = None) -> dict[str, str]:
        out = {}
        for sid in ids if ids is not None else self.ctx.readable(p):
            space = self.ctx.cfg.spaces[sid]
            out[sid] = " ".join([space.name, space.description, *space.topics]).strip()
        return out

    def _agents(self, p: Principal) -> dict[str, str]:
        out = {}
        for agent in self.ctx.cfg.intelligence_agents:
            if agent.get("available", True) is False or not p.can(list(agent.get("visible_to") or ["*"])):
                continue
            out[agent["name"]] = " ".join([agent.get("description", ""), *agent.get("capabilities", [])]).strip()
        return out

    def _sources(self, p: Principal) -> dict[str, str]:
        out = {}
        for sid, text in self._spaces(p).items():
            kinds = {c.get("type", "") for c in self.ctx.cfg.spaces[sid].connectors}
            out[sid] = f"{text} {' '.join(sorted(kinds))}".strip()
        return out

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
            e.require("agent_routing")
            options, kind = self._agents(p), "agent_routing"
        elif req.kind == "tool":
            e.require("agent_routing")
            if not req.tools:
                raise ContextgwError("invalid_request", "send the tools to choose among as `tools`")
            options, kind = dict(req.tools), "agent_routing"
        elif req.kind == "source":
            e.require("federation")
            options, kind = self._sources(p), "source_selection"
        else:
            e.require("context_discovery")
            options, kind = self._spaces(p), "context_routing"
        weights = self.ctx.cfg.intelligence_source_reliability if req.kind == "source" else None
        query = self._redact(req.query)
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
        if not self.engine.on("document_classification") or req.content_type == "text/csv":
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
                "duplicates": got["duplicates"], "stale": got["stale"]}

    def score(self, p: Principal, req: rq.ScoreRequest) -> dict:
        self.engine.require("retrieval_scoring")
        return self.engine.score(p, req.query, self._candidates(p, req), req.space)

    def evaluate(self, p: Principal, req: rq.ScoreRequest) -> dict:
        self.engine.require("evidence_validation")
        return self.engine.evaluate(p, req.query, self._candidates(p, req), req.space)

    def risk(self, p: Principal, req: rq.RiskRequest) -> dict:
        return self.engine.assess(p, self._redact(req.text), req.spaces)

    def discover(self, p: Principal, req: rq.DiscoverRequest) -> dict:
        """Choose the spaces for a query, search only those the caller may read, then check what came back."""
        e = self.engine
        e.require("context_discovery")
        routed = self.route(p, rq.RouteRequest(query=req.query))
        out = {"routing": {k: routed[k] for k in ("selected", "selected_spaces", "outcome", "candidates", "decision")},
               "results": [], "usage": {"tokens_returned": 0}}
        if routed["outcome"] != "accepted":
            out["reason"] = ("no registered space matches this query" if routed["outcome"] == "no_match"
                             else "not sure where this belongs: pick a space from the candidates and call search")
            return out
        found = self.ctx._search(p, rq.SearchRequest(query=req.query, spaces=routed["selected_spaces"], top_k=req.top_k,
                                                     token_budget=req.token_budget))
        results = found["results"]
        if results and e.on("retrieval_scoring"):
            scored = e.score(p, req.query, [{"id": r["chunk_id"], "text": self._redact(r["content"], r["space_id"])}
                                            for r in results])
            keep = set(scored["result"]["kept"])
            out["relevance"] = {"decision_id": scored["decision_id"], "dropped": scored["result"]["dropped"],
                                "outcome": scored["policy"]["outcome"]}
            results = [r for r in results if r["chunk_id"] in keep] or results
        if results and e.on("evidence_validation"):
            checked = e.evaluate(p, req.query, [{"id": r["chunk_id"], "text": self._redact(r["content"], r["space_id"])}
                                                for r in results])
            out["evidence"] = {k: checked["result"][k] for k in ("evidence_sufficient", "conflict_detected",
                                                                 "recommended_action", "possible_injection")}
            out["evidence"]["decision_id"] = checked["decision_id"]
        out["results"], out["usage"] = results, found["usage"]
        return out

    # Administration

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

    def compare(self, p: Principal, req: rq.PolicyCompare) -> dict:
        self.ctx.require_admin(p)
        return self.engine.compare(req.a, req.b, req.decision_type)

    def reviews(self, p: Principal, req: rq.ReviewQuery) -> dict:
        self.ctx.require_admin(p)
        return {"reviews": self.engine.store.reviews(req.status)}

    def review(self, p: Principal, req: rq.ReviewAction) -> dict:
        """Approving records a person's agreement; it never publishes, moves or deletes anything by itself."""
        self.ctx.require_admin(p)
        item = self.engine.store.resolve(req.review_id, "approved" if req.action == "approve" else "rejected",
                                         p.agent, req.note)
        if item is None:
            raise ContextgwError("not_found", f"no pending review '{req.review_id}'")
        return item

    def lifecycle(self, p: Principal, req: rq.LifecycleRequest) -> dict:
        self.ctx.require_admin(p)
        self.engine.require("lifecycle")
        if req.space_id:
            self.ctx.space(p, req.space_id)
        docs: dict[tuple[str, str], dict] = {}
        for sid in [req.space_id] if req.space_id else list(self.ctx.cfg.spaces):
            for c in self.ctx.store.chunks([sid], self.ctx.grants(p)):
                d = docs.setdefault((sid, c.document_id), {
                    "space_id": sid, "document_id": c.document_id, "text": "", "n": 0,
                    "title": (c.metadata.get("heading_path") or [None])[0], "updated": c.metadata.get("last_updated")})
                if d["n"] < self.ctx.cfg.intelligence_document_passages:
                    d["text"] += self._redact(c.text, sid) + "\n"
                    d["n"] += 1
        return self.engine.lifecycle(p, list(docs.values())[:req.limit])

    def retrieved(self, results: list[dict]) -> None:
        """Count which documents searches return, so rarely used ones can be found."""
        if not self.engine.enabled:
            return
        by_space: dict[str, set[str]] = {}
        for r in results:
            by_space.setdefault(r["space_id"], set()).add(r["document_id"])
        for sid, docs in by_space.items():
            self.engine.store.note_retrieved(sid, docs)

    def forget(self, space_id: str, document_id: str) -> None:
        if self.engine.enabled:
            self.engine.store.forget_document(space_id, document_id)
