# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Qdrant backend (`qdrant` extra): native vector search, filtered on a keyword grants payload before scoring. Each
point lists the space versions holding it (`spaces`), so copying a version rewrites payloads, never vectors."""

import uuid
from collections import defaultdict

from cx.core.model import Chunk
from cx.db.models import BaseStore, Scope, bm25, index_text, terms

KEYWORDS = ("spaces", "document_id", "chunk_id", "source", "acl")
PAGE = 1024


class QdrantStore(BaseStore):
    def __init__(self, url: str, collection: str = "cx", dimensions: int | None = None):
        from qdrant_client import QdrantClient, models

        self.m, self.name = models, collection
        self.db = QdrantClient(location=url) if url == ":memory:" else QdrantClient(url=url, timeout=10)
        if not self.db.collection_exists(collection):
            vectors = models.VectorParams(size=dimensions, distance=models.Distance.COSINE) if dimensions else {}
            self.db.create_collection(collection, vectors_config=vectors)
            if url != ":memory:":
                for key in KEYWORDS:
                    self.db.create_payload_index(collection, key, models.PayloadSchemaType.KEYWORD)
                self.db.create_payload_index(collection, "terms", models.TextIndexParams(
                    type=models.TextIndexType.TEXT, tokenizer=models.TokenizerType.WHITESPACE, lowercase=True))

    # Filters

    def _match(self, key: str, values) -> object:
        m = self.m
        return m.FieldCondition(key=key, match=m.MatchAny(any=list(values)) if isinstance(values, list)
                                else m.MatchValue(value=values))

    def _filter(self, scope: Scope, *more, **exact) -> object:
        must = [self._match("spaces", scope.spaces), *(self._match("acl", g) for g in scope.principals), *more]
        if source := scope.filters.get("source"):
            must.append(self._match("source", source))
        if after := scope.filters.get("updated_after"):
            must.append(self.m.FieldCondition(key="last_updated", range=self.m.DatetimeRange(gt=after)))
        must += [self._match(k, v) for k, v in exact.items() if v is not None]
        return self.m.Filter(must=must)

    def _scroll(self, flt, fields: bool | list[str] = True) -> list:
        """Every matching point, fetching only `fields` of the payload."""
        points, offset = [], None
        while True:
            page, offset = self.db.scroll(self.name, scroll_filter=flt, limit=PAGE, offset=offset, with_payload=fields)
            points += page
            if offset is None:
                return points

    def _respace(self, points: list, change) -> None:
        """Rewrite each point's `spaces` with `change`, one call per resulting list; points left in none are deleted."""
        groups = defaultdict(list)
        for p in points:
            groups[tuple(change(p.payload["spaces"]))].append(p.id)
        for spaces, ids in groups.items():
            if spaces:
                self.db.set_payload(self.name, {"spaces": list(spaces)}, points=ids)
            else:
                self.db.delete(self.name, points_selector=self.m.PointIdsList(points=ids))

    # Writes

    def _upsert(self, chunks: list[Chunk], vectors: list[list[float]] | None = None) -> None:
        for space_id, document_id in {(c.space_id, c.document_id) for c in chunks}:
            self._delete(space_id, document_id)
        points = []
        for c, v in zip(chunks, vectors or [None] * len(chunks), strict=True):
            t = terms(index_text(c))
            payload = {"chunk_id": c.chunk_id, "spaces": [c.space_id], "document_id": c.document_id, "seq": c.seq,
                       "text": c.text, "terms": " ".join(t), "length": len(t), "meta": c.metadata,
                       "acl": c.acl.get("read", []), "source": c.metadata.get("source"),
                       "last_updated": c.metadata.get("last_updated")}
            points.append(self.m.PointStruct(id=str(uuid.uuid4()), vector=v if v is not None else {}, payload=payload))
        for i in range(0, len(points), PAGE):
            self.db.upsert(self.name, points[i:i + PAGE])

    def _delete(self, space_id: str, document_id: str | None = None) -> int:
        must = [self._match("spaces", space_id),
                *([self._match("document_id", document_id)] if document_id is not None else [])]
        points = self._scroll(self.m.Filter(must=must), ["spaces"])
        self._respace(points, lambda spaces: [s for s in spaces if s != space_id])
        return len(points)

    def _copy(self, src: str, dst: str) -> None:
        self._respace(self._scroll(self.m.Filter(must=[self._match("spaces", src)]), ["spaces"]),
                      lambda spaces: [*spaces, dst])

    # Reads

    def _keyword(self, q: list[str], scope: Scope, limit: int) -> list[tuple[Chunk, float]]:
        flt = self._filter(scope)
        n = self.db.count(self.name, count_filter=flt).count
        flt.should = [self.m.FieldCondition(key="terms", match=self.m.MatchText(text=t)) for t in q]
        hits = self._scroll(flt)
        # Average length is taken over the visible matches, since Qdrant has no aggregate query.
        avgdl = sum(p.payload["length"] for p in hits) / len(hits) if hits else 1.0
        ranked = bm25(q, [(p, p.payload["chunk_id"], p.payload["terms"], p.payload["length"]) for p in hits],
                      n, avgdl, limit)
        return [(self._chunk(p, scope.spaces), s) for p, s in ranked]

    def _semantic(self, vector: list[float], scope: Scope, limit: int) -> list[tuple[Chunk, float]]:
        hits = self.db.query_points(self.name, query=vector, query_filter=self._filter(scope), limit=limit,
                                    with_payload=True).points
        return [(self._chunk(p, scope.spaces), float(p.score)) for p in hits]

    def _chunks(self, spaces, principals, document_id=None, chunk_id=None) -> list[Chunk]:
        points = self._scroll(self._filter(Scope(spaces, principals, {}), document_id=document_id, chunk_id=chunk_id))
        found = (self._chunk(p, spaces) for p in points)
        return sorted(found, key=lambda c: (c.space_id, c.document_id, c.seq, c.chunk_id))

    def _stats(self, space_id: str, principals: list[list[str]]) -> tuple[int, str | None]:
        points = self._scroll(self._filter(Scope([space_id], principals, {})), ["document_id", "last_updated"])
        stamps = [p.payload["last_updated"] for p in points if p.payload.get("last_updated")]
        return len({p.payload["document_id"] for p in points}), max(stamps, default=None)

    def _docs(self, space_id: str) -> dict[str, tuple[str | None, str | None]]:
        flt = self.m.Filter(must=[self._match("spaces", space_id), self._match("seq", 0)])
        return {p.payload["document_id"]: (p.payload["meta"].get("content_hash"), p.payload.get("source"))
                for p in self._scroll(flt, ["document_id", "source", "meta"])}

    def _linked(self, spaces: list[str], principals: list[list[str]], entities: list[str]) -> set[str]:
        flt = self._filter(Scope(spaces, principals, {}), self._match("meta.entities", entities))
        return {p.payload["document_id"] for p in self._scroll(flt, ["document_id"])}

    @staticmethod
    def _chunk(p, spaces: list[str]) -> Chunk:
        d = p.payload
        space = next(s for s in d["spaces"] if s in spaces)  # the version, among those asked for, holding the point
        return Chunk(d["chunk_id"], d["document_id"], space, d["text"], d["meta"], {"read": d["acl"]}, d["seq"])
