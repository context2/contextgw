# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Qdrant backend (optional `qdrant` extra): payload-filtered candidates, native vector search.

Grants are a keyword payload; every query carries them as a filter before scoring.
"""
from __future__ import annotations

import uuid

from cxd.core.model import Chunk

from .base import BaseStore, Scope, bm25, index_text, terms

KEYWORDS = ("space_id", "document_id", "chunk_id", "source", "acl")
PAGE = 1024


class QdrantStore(BaseStore):
    def __init__(self, url: str, collection: str = "cx", dimensions: int | None = None):
        from qdrant_client import QdrantClient, models

        self.m, self.name = models, collection
        self.db = QdrantClient(location=url) if url == ":memory:" else QdrantClient(url=url)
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

    def _filter(self, scope: Scope, **exact) -> object:
        must = [self._match("space_id", scope.spaces), *(self._match("acl", g) for g in scope.principals)]
        if source := scope.filters.get("source"):
            must.append(self._match("source", source))
        if after := scope.filters.get("updated_after"):
            must.append(self.m.FieldCondition(key="last_updated", range=self.m.DatetimeRange(gt=after)))
        must += [self._match(k, v) for k, v in exact.items() if v is not None]
        return self.m.Filter(must=must)

    def _scroll(self, flt, limit: int | None = None) -> list:
        points, offset = [], None
        while True:
            page, offset = self.db.scroll(self.name, scroll_filter=flt, limit=PAGE, offset=offset, with_payload=True)
            points += page
            if offset is None or (limit and len(points) >= limit):
                return points

    # Writes

    def upsert(self, chunks: list[Chunk], vectors: list[list[float]] | None = None) -> None:
        for space_id, document_id in {(c.space_id, c.document_id) for c in chunks}:
            self.delete_document(space_id, document_id)
        points = []
        for c, v in zip(chunks, vectors or [None] * len(chunks), strict=True):
            t = terms(index_text(c))
            payload = {"chunk_id": c.chunk_id, "space_id": c.space_id, "document_id": c.document_id, "seq": c.seq,
                       "text": c.text, "terms": " ".join(t), "length": len(t), "meta": c.metadata,
                       "acl": c.acl.get("read", []), "source": c.metadata.get("source"),
                       "last_updated": c.metadata.get("last_updated")}
            points.append(self.m.PointStruct(id=str(uuid.uuid5(uuid.NAMESPACE_URL, c.chunk_id)),
                                             vector=v if v is not None else {}, payload=payload))
        self.db.upsert(self.name, points)

    def delete_document(self, space_id: str, document_id: str) -> int:
        flt = self.m.Filter(must=[self._match("space_id", space_id), self._match("document_id", document_id)])
        count = self.db.count(self.name, count_filter=flt).count
        self.db.delete(self.name, points_selector=self.m.FilterSelector(filter=flt))
        return count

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
        return [(self._chunk(p), s) for p, s in ranked]

    def _semantic(self, vector: list[float], scope: Scope, limit: int) -> list[tuple[Chunk, float]]:
        hits = self.db.query_points(self.name, query=vector, query_filter=self._filter(scope), limit=limit,
                                    with_payload=True).points
        return [(self._chunk(p), float(p.score)) for p in hits]

    def chunks(self, spaces, principals, *, document_id=None, chunk_id=None) -> list[Chunk]:
        if not spaces:
            return []
        points = self._scroll(self._filter(Scope(spaces, principals, {}), document_id=document_id, chunk_id=chunk_id))
        return sorted((self._chunk(p) for p in points), key=lambda c: (c.space_id, c.document_id, c.seq))

    def doc_hash(self, space_id: str, document_id: str) -> str | None:
        flt = self.m.Filter(must=[self._match("space_id", space_id), self._match("document_id", document_id),
                                  self.m.FieldCondition(key="seq", match=self.m.MatchValue(value=0))])
        points = self.db.scroll(self.name, scroll_filter=flt, limit=1, with_payload=True)[0]
        return points[0].payload["meta"].get("content_hash") if points else None

    def documents(self, space_id: str, source: str) -> set[str]:
        flt = self.m.Filter(must=[self._match("space_id", space_id), self._match("source", source)])
        return {p.payload["document_id"] for p in self._scroll(flt)}

    def stats(self, space_id: str, principals: list[list[str]]) -> tuple[int, str | None]:
        points = self._scroll(self._filter(Scope([space_id], principals, {})))
        stamps = [p.payload["last_updated"] for p in points if p.payload.get("last_updated")]
        return len({p.payload["document_id"] for p in points}), max(stamps, default=None)

    @staticmethod
    def _chunk(p) -> Chunk:
        d = p.payload
        return Chunk(d["chunk_id"], d["document_id"], d["space_id"], d["text"], d["meta"], {"read": d["acl"]}, d["seq"])
