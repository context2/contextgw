# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""An in-process store for tests and demos: PostgresStore's visibility rules, nothing persisted, no services."""
import math
import threading

from contextgw.core.model import Chunk
from contextgw.db.models import BaseStore, Scope, bm25, index_text, terms
from contextgw.extensions import telemetry

STORES: dict[str, "MemoryStore"] = {}  # one per DB_DSN of the form memory://name, so every Context on it shares rows


def memory_store(dsn: str) -> "MemoryStore":
    return STORES.setdefault(dsn, MemoryStore())


class MemoryStore(BaseStore):
    def __init__(self):
        self.lock = threading.RLock()
        self.rows: dict[int, dict] = {}
        self.members: dict[str, set[int]] = {}  # space (or space version) -> the rows it holds
        self.vectors: dict[int, list[float]] = {}
        self.next = 1

    def reset(self) -> None:
        with self.lock:
            self.rows.clear()
            self.members.clear()
            self.vectors.clear()
            self._versions = {"active": {}, "building": {}, "pending": {}, "loaded": -60.0}

    def _visible(self, scope: Scope) -> list[tuple[str, int]]:
        """(space, row) pairs the scope sees: in one of its spaces, granted to every set, passing its filters."""
        sources, after = scope.filters.get("source"), scope.filters.get("updated_after")
        found = []
        for space in scope.spaces:
            for rid in self.members.get(space, ()):
                row = self.rows[rid]
                if not all(set(grants) & set(row["acl"]) for grants in scope.principals):
                    continue
                if sources and row["meta"].get("source") not in sources:
                    continue
                if after and not (row["meta"].get("last_updated") or "") > after:
                    continue
                found.append((space, rid))
        return found

    def _chunk(self, space: str, rid: int) -> Chunk:
        row = self.rows[rid]
        return Chunk(row["chunk_id"], row["document_id"], space, row["text"], dict(row["meta"]), {"read": row["acl"]},
                     row["seq"])

    def _upsert(self, chunks: list[Chunk], vectors: list[list[float]] | None = None) -> None:
        with self.lock:
            for space, document in {(c.space_id, c.document_id) for c in chunks}:
                self._unlink(space, document)
            for chunk, vector in zip(chunks, vectors or [None] * len(chunks), strict=True):
                words = terms(index_text(chunk))
                rid, self.next = self.next, self.next + 1
                self.rows[rid] = {"chunk_id": chunk.chunk_id, "document_id": chunk.document_id, "seq": chunk.seq,
                                  "text": chunk.text, "terms": " ".join(words), "length": len(words),
                                  "meta": dict(chunk.metadata), "acl": list(dict.fromkeys(chunk.acl.get("read", [])))}
                self.members.setdefault(chunk.space_id, set()).add(rid)
                if vector is not None:
                    self.vectors[rid] = vector

    def _unlink(self, space: str, document_id: str | None = None) -> list[int]:
        """Drop a document (or a whole version) from a space, then delete rows no space holds."""
        held = self.members.get(space, set())
        gone = [rid for rid in held if document_id is None or self.rows[rid]["document_id"] == document_id]
        held.difference_update(gone)
        for rid in gone:
            if not any(rid in rids for rids in self.members.values()):
                self.rows.pop(rid, None)
                self.vectors.pop(rid, None)
        return gone

    def _delete(self, space_id: str, document_id: str | None = None) -> int:
        with self.lock:
            return len(self._unlink(space_id, document_id))

    def _copy(self, src: str, dst: str) -> None:
        with self.lock:
            self.members.setdefault(dst, set()).update(self.members.get(src, ()))

    def _keyword(self, q: list[str], scope: Scope, limit: int) -> list[tuple[Chunk, float]]:
        with telemetry.span("contextgw.store.keyword", limit=limit), self.lock:
            seen = self._visible(scope)
            if not seen:
                return []
            avgdl = sum(self.rows[rid]["length"] for _, rid in seen) / len(seen)
            candidates = [((space, rid), self.rows[rid]["chunk_id"], self.rows[rid]["terms"], self.rows[rid]["length"])
                          for space, rid in seen if set(q) & set(self.rows[rid]["terms"].split())]
            return [(self._chunk(*key), score) for key, score in bm25(q, candidates, len(seen), avgdl, limit)]

    def _semantic(self, vector: list[float], scope: Scope, limit: int) -> list[tuple[Chunk, float]]:
        def cosine(other: list[float]) -> float:
            norm = math.sqrt(sum(a * a for a in vector)) * math.sqrt(sum(b * b for b in other))
            return sum(a * b for a, b in zip(vector, other, strict=True)) / norm if norm else 0.0

        with self.lock:
            hits = [(self._chunk(space, rid), cosine(self.vectors[rid])) for space, rid in self._visible(scope)
                    if rid in self.vectors]
        return sorted(hits, key=lambda hit: (-hit[1], hit[0].chunk_id))[:limit]

    def _chunks(self, spaces, principals, document_id=None, chunk_id=None) -> list[Chunk]:
        with self.lock:
            found = [self._chunk(space, rid) for space, rid in self._visible(Scope(spaces, principals, {}))]
        found = [c for c in found if (document_id is None or c.document_id == document_id)
                 and (chunk_id is None or c.chunk_id == chunk_id)]
        return sorted(found, key=lambda c: (c.space_id, c.document_id, c.seq))

    def _stats(self, space_id: str, principals: list[list[str]]) -> tuple[int, str | None]:
        with self.lock:
            seen = [self.rows[rid] for _, rid in self._visible(Scope([space_id], principals, {}))]
        stamps = [row["meta"].get("last_updated") for row in seen if row["meta"].get("last_updated")]
        return len({row["document_id"] for row in seen}), max(stamps, default=None)

    def _docs(self, space_id: str, document_id: str | None = None) -> dict[str, tuple[str | None, str | None]]:
        with self.lock:
            rows = [self.rows[rid] for rid in self.members.get(space_id, ()) if self.rows[rid]["seq"] == 0]
        return {row["document_id"]: (row["meta"].get("content_hash"), row["meta"].get("source")) for row in rows
                if document_id is None or row["document_id"] == document_id}

    def _linked(self, spaces: list[str], principals: list[list[str]], entities: list[str]) -> set[str]:
        with self.lock:
            return {self.rows[rid]["document_id"] for _, rid in self._visible(Scope(spaces, principals, {}))
                    if set(entities) & set(self.rows[rid]["meta"].get("entities") or ())}

    def check(self, embedder=None, repair: bool = False) -> dict:
        return {"rows": len(self.rows), "points": len(self.vectors), "stray": 0, "missing": 0, "stale": 0,
                "repaired": repair}

    @property
    def components(self) -> dict:
        return {"memory": self.ping}

    def ping(self) -> str:
        return "ok"
