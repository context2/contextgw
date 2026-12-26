# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Decision history, review queue, policy versions and document fingerprints: in PostgreSQL, else in files."""
import json
import threading
from collections import Counter
from contextlib import suppress
from datetime import UTC, datetime
from pathlib import Path

from contextgw.core.config import Config
from contextgw.core.model import ISO

COLLECTIONS = ("POLICIES", "REVIEWS", "FINGERPRINTS", "RETRIEVALS", "GAPS", "FEATURES", "DISCOVERY")  # INTELLIGENCE_*
DEFERRED = {"review_items": "REVIEWS", "prints": "FINGERPRINTS", "seen": "RETRIEVALS", "gap_items": "GAPS",
            "discovery_settings": "DISCOVERY"}  # attribute -> collection, read on first use


def now() -> str:
    return datetime.now(UTC).strftime(ISO)


def percentile(values: list[float], q: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int(q * len(ordered)))]


class FileBackend:
    """Decisions in a JSON-lines file and the collections in one JSON file, beside the audit log."""

    def __init__(self, folder: Path):
        self.lock = threading.Lock()
        self.log = folder / "decisions.jsonl"
        self.file = folder / "intelligence.json"
        folder.mkdir(parents=True, exist_ok=True)
        self.data: dict[str, dict] = {name: {} for name in COLLECTIONS}
        if self.file.exists():
            with suppress(OSError, ValueError):  # a damaged file starts empty rather than stopping the gateway
                self.data |= json.loads(self.file.read_text())

    def add(self, decision: dict) -> None:
        with self.lock, self.log.open("a") as f:
            f.write(json.dumps(decision) + "\n")

    def decisions(self, kind: str | None, agent: str | None, limit: int) -> list[dict]:
        if not self.log.exists():
            return []
        found = []
        for line in reversed(self.log.read_text().splitlines()):
            if not line.strip():
                continue
            d = json.loads(line)
            if (kind is None or d["decision_type"] == kind) and (agent is None or d["agent"] == agent):
                found.append(d)
                if len(found) >= limit:
                    break
        return found

    def trim(self, keep: int) -> None:
        with self.lock:
            lines = [line for line in self.log.read_text().splitlines() if line.strip()] if self.log.exists() else []
            if len(lines) > keep:
                self.log.write_text("\n".join(lines[-keep:]) + "\n")

    def load(self, name: str) -> dict[str, dict]:
        return dict(self.data[name])

    def put(self, name: str, entries: dict[str, dict]) -> None:
        with self.lock:
            self.data[name] |= entries
            self._save()

    def drop(self, name: str, keys: list[str]) -> None:
        with self.lock:
            for key in keys:
                self.data[name].pop(key, None)
            self._save()

    def _save(self) -> None:
        tmp = self.file.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.data))
        tmp.replace(self.file)


class SqlBackend:
    """PostgreSQL tables INTELLIGENCE_DECISIONS and INTELLIGENCE_<collection>, with upper-case names throughout."""

    def __init__(self, dsn: str):
        import sqlalchemy as sa
        from sqlalchemy.dialects.postgresql import JSONB, insert

        from contextgw.providers.sql import create_missing, engine
        self.sa, self.insert, self.engine = sa, insert, engine(dsn)
        meta = sa.MetaData()
        self.decisions_table = sa.Table(
            "INTELLIGENCE_DECISIONS", meta, sa.Column("DECISION_ID", sa.Text, primary_key=True, key="decision_id"),
            sa.Column("DECISION_TYPE", sa.Text, nullable=False, key="decision_type"),
            sa.Column("AGENT", sa.Text, nullable=False, key="agent"),
            sa.Column("CREATED_AT", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False,
                      key="created_at"),
            sa.Column("ENTRY", JSONB, nullable=False, key="entry"),
            sa.Index("IX_INTELLIGENCE_DECISIONS_CREATED_AT", "created_at"))
        self.tables = {name: sa.Table(
            f"INTELLIGENCE_{name}", meta, sa.Column("ENTRY_KEY", sa.Text, primary_key=True, key="entry_key"),
            sa.Column("ENTRY", JSONB, nullable=False, key="entry"),
            sa.Column("UPDATED_AT", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False,
                      key="updated_at")) for name in COLLECTIONS}
        create_missing(meta, self.engine)

    def add(self, decision: dict) -> None:
        t = self.decisions_table
        with self.engine.begin() as conn:
            conn.execute(self.insert(t).values(decision_id=decision["decision_id"], entry=decision,
                                               decision_type=decision["decision_type"], agent=decision["agent"])
                         .on_conflict_do_nothing())

    def decisions(self, kind: str | None, agent: str | None, limit: int) -> list[dict]:
        t = self.decisions_table
        query = self.sa.select(t.c.entry).order_by(t.c.created_at.desc(), t.c.decision_id.desc()).limit(limit)
        if kind:
            query = query.where(t.c.decision_type == kind)
        if agent:
            query = query.where(t.c.agent == agent)
        with self.engine.connect() as conn:
            return list(conn.execute(query).scalars())

    def trim(self, keep: int) -> None:
        t, sa = self.decisions_table, self.sa
        oldest = sa.select(t.c.decision_id).order_by(t.c.created_at.desc(), t.c.decision_id.desc()).offset(keep)
        with self.engine.begin() as conn:
            conn.execute(sa.delete(t).where(t.c.decision_id.in_(oldest)))

    def load(self, name: str) -> dict[str, dict]:
        t = self.tables[name]
        with self.engine.connect() as conn:
            return {k: v for k, v in conn.execute(self.sa.select(t.c.entry_key, t.c.entry))}  # noqa: C416

    def put(self, name: str, entries: dict[str, dict]) -> None:
        t = self.tables[name]
        with self.engine.begin() as conn:
            for key, entry in entries.items():
                stmt = self.insert(t).values(entry_key=key, entry=entry)
                conn.execute(stmt.on_conflict_do_update(index_elements=[t.c.entry_key],
                                                        set_={t.c.entry: stmt.excluded.entry,
                                                              t.c.updated_at: self.sa.func.now()}))

    def drop(self, name: str, keys: list[str]) -> None:
        t = self.tables[name]
        with self.engine.begin() as conn:
            conn.execute(self.sa.delete(t).where(t.c.entry_key.in_(keys)))


class DecisionStore:
    """What the engine remembers. No document content is kept, only ids, outcomes, scores and counts."""

    def __init__(self, backend, keep: int = 20000, buckets: int = 5):
        self.backend, self.keep, self.buckets = backend, keep, buckets
        self.lock = threading.Lock()
        self.loading = threading.Lock()  # one load of each deferred collection, however many callers ask at once
        self.writes = 0
        self.policies = backend.load("POLICIES")
        self.feature_flags = backend.load("FEATURES")

    def __getattr__(self, name: str):
        """A deferred collection, read on its first use: they grow with every document, so starting never waits."""
        collection = DEFERRED.get(name)
        if collection is None or "loading" not in self.__dict__:
            raise AttributeError(name)
        with self.loading:
            if name not in self.__dict__:
                self.__dict__[name] = self.backend.load(collection)
        return self.__dict__[name]

    def preload(self) -> None:
        """Read every deferred collection now, e.g. once the gateway serves, so no request waits for one."""
        for name in DEFERRED:
            getattr(self, name)

    @classmethod
    def open(cls, cfg: Config) -> "DecisionStore":
        dsn = cfg.dsn or ""
        backend = SqlBackend(dsn) if dsn.startswith("postgres") else FileBackend(Path(cfg.audit).parent)
        return cls(backend, cfg.intelligence_decisions_keep, cfg.intelligence_confidence_buckets)

    # Decisions

    def record(self, decision: dict) -> None:
        self.backend.add(decision)
        self.writes += 1
        if self.writes % max(1, self.keep // 4) == 0:  # trimmed in batches, not on every write
            self.backend.trim(self.keep)

    def decisions(self, kind: str | None = None, agent: str | None = None, limit: int = 100) -> list[dict]:
        """The latest decisions, newest first."""
        return self.backend.decisions(kind, agent, limit)

    def usage(self, price_per_million: float, agent: str | None = None) -> dict:
        rows = self.backend.decisions(None, agent, self.keep)
        latency = [r["latency_ms"] for r in rows if not r.get("cache_hit")]
        confidence = [r["result"]["confidence"] for r in rows if r.get("result", {}).get("confidence") is not None]
        top = self.buckets - 1
        counts = Counter(min(int(c * self.buckets), top) for c in confidence)
        per_agent: dict[str, dict] = {}
        by_type: dict[str, dict] = {}
        for r in rows:
            a = per_agent.setdefault(r["agent"], {"decisions": 0, "tokens": 0, "fallbacks": 0})
            a["decisions"] += 1
            a["tokens"] += r.get("tokens", 0)
            a["fallbacks"] += bool(r.get("fallback"))
            t = by_type.setdefault(r["decision_type"], {"decisions": 0, "latency_ms": []})
            t["decisions"] += 1
            if not r.get("cache_hit"):
                t["latency_ms"].append(r["latency_ms"])
        for a in per_agent.values():
            a["cost_usd"] = round(a["tokens"] * price_per_million / 1_000_000, 6)
        n = len(rows)
        return {
            "decisions": n,
            "fallback_rate": round(sum(bool(r.get("fallback")) for r in rows) / n, 4) if n else 0.0,
            "error_rate": round(sum(bool(r.get("error")) for r in rows) / n, 4) if n else 0.0,
            "latency_ms": {name: round(percentile(latency, q), 1) for name, q in
                           (("p50", 0.5), ("p95", 0.95), ("p99", 0.99))},
            "confidence": {f"{i / self.buckets:.2f}-{(i + 1) / self.buckets:.2f}": counts.get(i, 0)
                           for i in range(self.buckets)},
            "low_confidence": sum(1 for r in rows if r.get("policy", {}).get("outcome") not in (None, "accepted")),
            "by_agent": per_agent,
            "by_type": {k: {"decisions": v["decisions"], "latency_p95_ms": round(percentile(v["latency_ms"], 0.95), 1)}
                        for k, v in by_type.items()},
            "accuracy": self.accuracy(),
        }

    # Policy versions

    def policy_versions(self) -> list[dict]:
        return sorted(self.policies.values(), key=lambda v: int(v["version"][1:]))

    def add_policy_version(self, policies: dict, by: str) -> dict:
        with self.lock:
            version = {"version": f"v{len(self.policies) + 1}", "at": now(), "by": by, "policies": policies}
            self.policies[version["version"]] = version
            self.backend.put("POLICIES", {version["version"]: version})
        return version

    def set_feature(self, name: str, on: bool, by: str) -> None:
        with self.lock:
            self.feature_flags[name] = {"on": on, "by": by, "at": now()}
            self.backend.put("FEATURES", {name: self.feature_flags[name]})

    def set_discovery(self, agent: str, settings: dict, by: str) -> None:
        with self.lock:
            self.discovery_settings[agent] = {**settings, "by": by, "at": now()}
            self.backend.put("DISCOVERY", {agent: self.discovery_settings[agent]})

    # Review queue

    def add_review(self, kind: str, decision_id: str, suggestion: dict, subject: str, agent: str) -> dict:
        with self.lock:
            item = {"review_id": f"rev_{len(self.review_items) + 1}", "decision_type": kind,
                    "decision_id": decision_id, "subject": subject, "suggestion": suggestion, "agent": agent,
                    "status": "pending", "at": now()}
            self.review_items[item["review_id"]] = item
            self.backend.put("REVIEWS", {item["review_id"]: item})
        return item

    def reviews(self, status: str | None = None) -> list[dict]:
        return [r for r in self.review_items.values() if status is None or r["status"] == status]

    def resolve(self, review_id: str, status: str, by: str, note: str | None) -> dict | None:
        with self.lock:
            item = self.review_items.get(review_id)
            if not item or item["status"] != "pending":
                return None
            item |= {"status": status, "resolved_by": by, "resolved_at": now(), "note": note}
            self.backend.put("REVIEWS", {review_id: item})
            return item

    def accuracy(self) -> dict:
        """Agreement of the provider's suggestions with what people decided, per decision type."""
        out: dict[str, dict] = {}
        for r in self.review_items.values():
            if r["status"] in ("approved", "rejected"):
                a = out.setdefault(r["decision_type"], {"reviewed": 0, "approved": 0})
                a["reviewed"] += 1
                a["approved"] += r["status"] == "approved"
        return {k: {**v, "accuracy": round(v["approved"] / v["reviewed"], 4)} for k, v in out.items()}

    # Documents: fingerprints for duplicates, and how often each is retrieved

    def keep_fingerprint(self, space_id: str, document_id: str, shingles: list[int], title: str | None) -> None:
        entry = {"space_id": space_id, "document_id": document_id, "shingles": shingles, "title": title, "at": now()}
        with self.lock:
            self.prints[f"{space_id}/{document_id}"] = entry
            self.backend.put("FINGERPRINTS", {f"{space_id}/{document_id}": entry})

    def fingerprints(self, space_id: str | None = None) -> list[dict]:
        return [f for f in self.prints.values() if space_id is None or f["space_id"] == space_id]

    def forget_document(self, space_id: str, document_id: str) -> None:
        key = f"{space_id}/{document_id}"
        with self.lock:
            self.prints.pop(key, None)
            self.seen.pop(key, None)
            self.backend.drop("FINGERPRINTS", [key])
            self.backend.drop("RETRIEVALS", [key])

    def note_retrieved(self, space_id: str, document_ids: set[str]) -> None:
        if not document_ids:
            return
        with self.lock:
            changed = {}
            for doc in document_ids:
                entry = self.seen.setdefault(f"{space_id}/{doc}", {"count": 0, "last": None})
                entry["count"] += 1
                entry["last"] = now()
                changed[f"{space_id}/{doc}"] = entry
            self.backend.put("RETRIEVALS", changed)

    # Knowledge gaps: the terms of searches that found nothing, counted; never the query itself

    def note_gap(self, terms: list[str], spaces: list[str], keep: int) -> None:
        key = " ".join(sorted(terms))
        with self.lock:
            gap = self.gap_items.setdefault(key, {"terms": sorted(terms), "count": 0, "spaces": [], "last": None})
            gap["count"] += 1
            gap["last"] = now()
            gap["spaces"] = sorted(set(gap["spaces"]) | set(spaces))
            dropped = []
            if len(self.gap_items) > keep:
                dropped = sorted(self.gap_items, key=lambda k: self.gap_items[k]["count"])[:len(self.gap_items) - keep]
                for k in dropped:
                    self.gap_items.pop(k)
            self.backend.put("GAPS", {key: gap})
            if dropped:
                self.backend.drop("GAPS", dropped)

    def gaps(self, limit: int) -> list[dict]:
        return sorted(self.gap_items.values(), key=lambda g: -g["count"])[:limit]

    def retrieved(self, space_id: str, document_id: str) -> dict:
        return self.seen.get(f"{space_id}/{document_id}", {"count": 0, "last": None})
