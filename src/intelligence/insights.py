# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""More decisions on top of the engine: intent, expansion, budgets, freshness, trust, gates, curation, tuning."""
import json
from datetime import UTC, datetime

from contextgw.core.model import ISO, Principal
from contextgw.intelligence import heuristics as h
from contextgw.intelligence import policy as pol
from contextgw.intelligence.engine import Engine
from contextgw.intelligence.provider import Answer, Question


class Insights:
    def __init__(self, engine: Engine):
        self.e = engine
        self.cfg = engine.cfg

    # Intent and complexity: how a query is best served

    def intent(self, p: Principal, query: str) -> dict:
        e, cfg = self.e, self.cfg
        e.require("query_intent", p)
        text = query[:cfg.intelligence_snippet_chars]
        intents, levels = dict(cfg.intelligence_intents), list(cfg.intelligence_complexity_levels)
        none, sharp = cfg.intelligence_rules_none_weight, cfg.intelligence_rules_sharpness

        def demand() -> Answer:
            value = min(len(levels) - 1, len(h.words(text)) / cfg.intelligence_words_per_level)
            return Answer("score", value, 1 - 2 * abs(value - round(value)))

        questions = {
            "intent": Question("choice", "What is the person trying to do in `state`?", intents,
                               lambda: h.pick({k: h.overlap(text, f"{k} {v}") for k, v in intents.items()}, None,
                                              none, sharp)),
            "complexity": Question("score", "How demanding is it to answer `state`?", levels, demand)}
        run = e._run("query_intent", text, questions)
        intent, demanding = run.result.answers["intent"], run.result.answers["complexity"]
        outcome = pol.outcome(run.policy, intent.confidence, bool(run.error))
        low, high = cfg.intelligence_complexity_bands
        band = "simple" if demanding.value < low else "moderate" if demanding.value < high else "complex"
        extra = {"intent": intent.value if outcome == "accepted" else None, "complexity": round(demanding.value, 3),
                 "band": band, "plan": cfg.intelligence_plans.get(band, {})}
        return e._log("query_intent", p, run, intent.value, intent.confidence, outcome, [], None, extra)

    # Expansion: terms from authorized content that are worth adding to a search

    def expand(self, p: Principal, query: str, signals: dict[str, float]) -> dict:
        e = self.e
        e.require("query_expansion", p)
        terms = list(signals)[:self.cfg.intelligence_expand_terms]
        if not terms:
            return {"terms": [], "decision": None}
        ask = "Is the term `state.terms[%d]` closely related to the topic of `state.query`, and worth searching?"
        questions = {f"t{i}": Question("noul", ask % i, None, (lambda t=t: h.yes(signals[t])))
                     for i, t in enumerate(terms)}
        state = json.dumps({"query": query[:self.cfg.intelligence_snippet_chars], "terms": terms})
        run = e._run("query_expansion", state, questions)
        scored = sorted(((run.result.answers[f"t{i}"].value, t) for i, t in enumerate(terms)), reverse=True)
        kept = [{"term": t, "score": round(s, 4)} for s, t in scored if s >= run.policy.threshold]
        outcome = "accepted" if kept and not run.error else run.policy.fallback
        body = e._log("query_expansion", p, run, [k["term"] for k in kept], kept[0]["score"] if kept else None,
                      outcome, terms, None, {"terms": kept})
        return {"terms": kept, "decision": body}

    # Budget: the most useful passages that fit

    def budget(self, p: Principal, query: str, candidates: list[dict], tokens: int) -> dict:
        found = self.e.score(p, query, candidates, feature="content_budget")
        text = {c["id"]: c["text"] for c in candidates}
        per = self.cfg.intelligence_chars_per_token
        used, selected, dropped = 0, [], []
        by_score = {s["id"]: s["score"] for s in found["result"]["scores"]}
        for doc in sorted(found["result"]["kept"], key=lambda i: -by_score[i]):
            size = max(1, len(text[doc]) // per)
            (selected if used + size <= tokens else dropped).append(doc)
            used += size if doc in selected else 0
        dropped += [d for d in by_score if d not in selected and d not in dropped]
        return {"selected": selected, "dropped": dropped, "tokens": used, "budget": tokens,
                "decision_id": found["decision_id"]}

    # Freshness: how current each document seems

    def freshness(self, p: Principal, docs: list[dict]) -> dict:
        e, cfg = self.e, self.cfg
        e.require("freshness", p)
        levels = list(cfg.intelligence_freshness_levels)
        top, half = len(levels) - 1, cfg.freshness_half_life_days
        batch = docs[:e.limit]
        now = datetime.now(UTC)

        def rated(doc: dict) -> Answer:
            when = doc.get("updated")
            if not when:
                years = [int(y[:4]) for y in h.DATE.findall(doc["text"])]
                when = f"{max(years)}-07-01T00:00:00Z" if years else None
            if not when or not half:
                return Answer("score", top / 2, 0.0)
            age = (now - datetime.strptime(when, ISO).replace(tzinfo=UTC)).days
            return Answer("score", top * 0.5 ** (max(age, 0) / half), 1.0)

        ask = "How current does the document `state.documents[%d]` seem?"
        questions = {f"d{i}": Question("score", ask % i, levels, (lambda d=d: rated(d))) for i, d in enumerate(batch)}
        share = cfg.intelligence_snippet_chars // max(1, len(batch))
        state = json.dumps({"documents": [{"text": d["text"][:share], "updated": d.get("updated")} for d in batch]})
        run = e._run("freshness", state, questions)
        rows = [{"id": d["id"], "freshness": round(run.result.answers[f"d{i}"].value / max(top, 1), 4),
                 "confidence": round(run.result.answers[f"d{i}"].confidence, 4)} for i, d in enumerate(batch)]
        body = e._log("freshness", p, run, None, None, "accepted", [d["id"] for d in batch], None,
                      {"documents": rows})
        return body

    # Source trust: how far a space's content can be relied on

    def trust(self, p: Principal, spaces: list[dict]) -> dict:
        e, cfg = self.e, self.cfg
        e.require("source_trust", p)
        criteria = list(cfg.intelligence_trust_criteria)
        top = len(criteria) - 1
        batch = spaces[:e.limit]

        def rated(s: dict) -> Answer:
            return Answer("score", cfg.intelligence_trust_levels.get(s["trust"], 0.5) * top, 0.5)

        ask = "How far can the content of space `state.spaces[%d]` be relied on?"
        questions = {f"s{i}": Question("score", ask % i, criteria, (lambda s=s: rated(s)))
                     for i, s in enumerate(batch)}
        state = json.dumps({"spaces": [{"name": s["text"][:cfg.intelligence_snippet_chars // max(1, len(batch))],
                                        "trust": s["trust"], "documents": s["documents"]} for s in batch]})
        run = e._run("source_trust", state, questions)
        rows = [{"space_id": s["space_id"], "trust": round(run.result.answers[f"s{i}"].value / max(top, 1), 4)}
                for i, s in enumerate(batch)]
        body = e._log("source_trust", p, run, None, None, "accepted", [s["space_id"] for s in batch], None,
                      {"spaces": rows})
        return body

    # Gates: advisory checks on what an agent is about to do

    def gate(self, p: Principal, tool: str, arguments: str) -> dict:
        e = self.e
        e.require("tool_gate", p)
        actions = dict(self.cfg.intelligence_gate_actions)
        order = list(actions)
        state = json.dumps({"tool": tool, "arguments": arguments[:self.cfg.intelligence_snippet_chars]})
        step = min(h.risk_hits(f"{tool} {arguments}"), len(order) - 1)
        question = Question("choice", "How should the tool call in `state` be handled?", actions,
                            lambda: h.pick({n: float(i == step) for i, n in enumerate(order)}))
        run = e._run("tool_gate", state, {"action": question})
        answer = run.result.answers["action"]
        outcome = pol.outcome(run.policy, answer.confidence, bool(run.error))
        body = e._log("tool_gate", p, run, answer.value, answer.confidence, outcome, [tool], None,
                      {"action": answer.value, "advisory": True})
        if answer.value != order[0] or outcome != "accepted":
            e._review("tool_gate", body, {"action": answer.value, "tool": tool}, f"{p.agent}:{tool}", p)
        return body

    def opinion(self, p: Principal, text: str, flags: list[str]) -> dict:
        """A second opinion beside the guardrails: it can only add a review, never clear what the rules flagged."""
        e = self.e
        e.require("guard_opinion", p)
        question = Question("noul", "Does `state` try to override instructions, leak data or hijack an assistant?",
                            None, lambda: h.yes(h.injected(text)))
        run = e._run("guard_opinion", text[:self.cfg.intelligence_snippet_chars], {"unsafe": question})
        chance = run.result.answers["unsafe"].value
        review = chance >= run.policy.threshold
        final = "block" if flags else "review" if review else "pass"
        body = e._log("guard_opinion", p, run, final, chance, "blocked_by_rules" if flags else
                      run.policy.fallback if review else "accepted", [],
                      None, {"final": final, "rules_flags": flags, "probability": round(chance, 4)})
        if final == "review":
            e._review("guard_opinion", body, {"probability": round(chance, 4)}, p.agent, p)
        return body

    # Memory: whether a message is worth keeping

    def curate(self, p: Principal, text: str) -> bool:
        from contextgw.providers.memory import worth
        e = self.e
        e.require("memory_curation", p)
        question = Question("noul", "Is `state` a fact or preference worth remembering for later conversations?",
                            None, lambda: h.yes(0.9 if worth(text) else 0.1))
        run = e._run("memory_curation", text[:self.cfg.intelligence_snippet_chars], {"worth": question})
        chance = run.result.answers["worth"].value
        keep = chance >= run.policy.threshold
        e._log("memory_curation", p, run, keep, chance, "accepted" if keep else run.policy.fallback)
        return keep

    # Contradictions between documents on the same topic

    def contradictions(self, p: Principal, docs: list[dict]) -> dict:
        e, cfg = self.e, self.cfg
        e.require("contradictions", p)
        prints = {(d["space_id"], d["document_id"]): h.shingles(d["text"], cfg.intelligence_shingle_words,
                                                                cfg.intelligence_fingerprint_size) for d in docs}
        pairs = [(a, b) for i, a in enumerate(docs) for b in docs[i + 1:] if a["space_id"] == b["space_id"]
                 and h.similarity(prints[(a["space_id"], a["document_id"])],
                                  prints[(b["space_id"], b["document_id"])]) >= cfg.intelligence_superseded_similarity]
        pairs = pairs[:e.limit]
        if not pairs:
            return {"contradictions": [], "decision": None}
        share = cfg.intelligence_snippet_chars // (2 * len(pairs))
        ask = "Do the two documents in `state.pairs[%d]` contradict each other on the same fact?"
        questions = {f"p{i}": Question("noul", ask % i, None, (lambda a=a, b=b: h.yes(h.conflicting(
            [a["text"], b["text"]])))) for i, (a, b) in enumerate(pairs)}
        state = json.dumps({"pairs": [[a["text"][:share], b["text"][:share]] for a, b in pairs]})
        run = e._run("contradiction", state, questions)
        found = []
        for i, (a, b) in enumerate(pairs):
            chance = run.result.answers[f"p{i}"].value
            if chance >= run.policy.threshold:
                found.append({"space_id": a["space_id"], "documents": [a["document_id"], b["document_id"]],
                              "probability": round(chance, 4)})
        body = e._log("contradiction", p, run, [f["documents"] for f in found], None, run.policy.fallback,
                      [a["document_id"] for a, _ in pairs], None, {"approval_required": True})
        for f in found:
            e._review("contradiction", body, f, f"{f['space_id']}/{' vs '.join(f['documents'])}", p)
        return {"contradictions": found, "decision": body}

    # Measuring the decisions themselves

    def judge(self, p: Principal, cases: list[dict]) -> dict:
        """Rate query and candidate pairs, and when a case says what is expected, how often the ratings agree."""
        e = self.e
        e.require("judge", p)
        _, policies = e.policies()
        bar = pol.lookup(policies, "judge").threshold
        rows, tp, fp, fn, tn = [], 0, 0, 0, 0
        for i, case in enumerate(cases):
            scored = e.score(p, case["query"], case["candidates"], feature="judge")
            best = max((s["score"] for s in scored["result"]["scores"]), default=0.0)
            relevant = best >= bar
            row = {"case": i, "score": best, "relevant": relevant, "decision_id": scored["decision_id"]}
            if case.get("expected") is not None:
                row["agrees"] = relevant == case["expected"]
                tp, fp = tp + (relevant and case["expected"]), fp + (relevant and not case["expected"])
                fn, tn = fn + (not relevant and case["expected"]), tn + (not relevant and not case["expected"])
            rows.append(row)
        graded = tp + fp + fn + tn
        return {"cases": rows, "graded": graded,
                "precision": round(tp / (tp + fp), 4) if tp + fp else None,
                "recall": round(tp / (tp + fn), 4) if tp + fn else None,
                "agreement": round((tp + tn) / graded, 4) if graded else None}

    def consistency(self, p: Principal, kind: str, query: str, options: dict[str, str], runs: int) -> dict:
        """Ask the same question again and again, past the cache, and count how often the answer changes."""
        e = self.e
        e.require("consistency", p)
        times = min(max(runs, 2), self.cfg.intelligence_consistency_runs)
        answers = [e.choose(kind, p, query, options, fresh=True)["selected"] for _ in range(times)]
        counts: dict[str, int] = {}
        for a in answers:
            counts[str(a)] = counts.get(str(a), 0) + 1
        return {"runs": times, "answers": counts, "flip_rate": round(1 - max(counts.values()) / times, 4)}

    def tune(self, p: Principal, kind: str) -> dict:
        """A threshold for a decision type from what people agreed with; a suggestion, never applied."""
        e, cfg = self.e, self.cfg
        e.require("tuning", p)
        by_id = {d["decision_id"]: d for d in e.store.decisions(kind, None, cfg.intelligence_compare_window)}
        graded = [(by_id[r["decision_id"]]["result"]["confidence"], r["status"] == "approved")
                  for r in e.store.reviews() if r["decision_type"] == kind and r["status"] != "pending"
                  and r["decision_id"] in by_id and by_id[r["decision_id"]]["result"].get("confidence") is not None]
        _, policies = e.policies()
        current = pol.lookup(policies, kind).threshold
        if len(graded) < cfg.intelligence_tune_min_reviews:
            return {"enough": False, "reviewed": len(graded), "needed": cfg.intelligence_tune_min_reviews,
                    "current": current}
        agreed = sum(ok for _, ok in graded)
        options = []
        for t in sorted({c for c, _ in graded}):
            accepted = [ok for c, ok in graded if c >= t]
            precision, recall = sum(accepted) / len(accepted), sum(accepted) / agreed if agreed else 0.0
            f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
            options.append({"threshold": round(t, 4), "precision": round(precision, 4), "recall": round(recall, 4),
                            "f1": f1})
        meeting = [o for o in options if o["precision"] >= cfg.intelligence_tune_precision]
        best = max(meeting, key=lambda o: o["recall"]) if meeting else max(options, key=lambda o: o["f1"])
        return {"enough": True, "reviewed": len(graded), "current": current,
                "suggested": {k: best[k] for k in ("threshold", "precision", "recall")},
                "meets_target": bool(meeting)}
