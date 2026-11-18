# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Backend-neutral retrieval: tokenising, BM25, rank fusion, and the store contract. Backends only fetch candidates the
caller may see; ranking happens here, so every backend scores alike and hidden content never reaches the scorer."""

import heapq
import math
import re
from abc import ABC, abstractmethod
from typing import NamedTuple

from cxd.core.model import Chunk, CXError

K1, B, RRF_K = 1.2, 0.75, 60
_WORD = re.compile(r"\w+")
_CJK = re.compile(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]")
_SUFFIXES = ("ations", "ation", "ings", "ing", "ions", "ion", "es", "ed", "e", "s")


def _english(word: str) -> str:
    for s in _SUFFIXES:
        if word.endswith(s) and len(word) - len(s) >= 3:
            return word[: -len(s)]
    return word


class Analyzer:
    """Text to index terms: `english` (light stemming), `simple` (none), or `snowball:<language>`.

    CJK runs are split into character bigrams, since they have no spaces between words.
    """

    def __init__(self, spec: str = "english"):
        kind, _, language = spec.partition(":")
        self.spec = spec
        if kind == "snowball":
            import snowballstemmer

            self.stem = snowballstemmer.stemmer(language or "english").stemWord
        elif kind in ("english", "simple"):
            self.stem = _english if kind == "english" else str
        else:
            raise ValueError(f"unknown analyzer '{spec}'; use english, simple or snowball:<language>")

    def __call__(self, text: str) -> list[str]:
        out = []
        for word in _WORD.findall(text.lower()):
            if _CJK.search(word):
                out += [word[i:i + 2] for i in range(max(len(word) - 1, 1))]
            else:
                out.append(self.stem(word))
        return out


ANALYZER = Analyzer()


def configure(spec: str) -> None:
    """Select the analyzer for indexing and queries; changing it re-indexes on the next sync."""
    global ANALYZER
    if ANALYZER.spec != spec:
        ANALYZER = Analyzer(spec)


def terms(text: str) -> list[str]:
    return ANALYZER(text)


def index_text(chunk: Chunk) -> str:
    """What gets indexed and embedded: the chunk plus its document context."""
    context = chunk.metadata.get("context")
    return f"{context}\n{chunk.text}" if context else chunk.text


def diversify(hits: list[tuple[Chunk, float]], top_k: int, per_document: int | None = None,
              threshold: float = 0.8) -> list[tuple[Chunk, float]]:
    """Drop near-duplicates (term-set Jaccard >= threshold) and cap results per document."""
    kept, seen, per_doc = [], [], {}
    for chunk, score in hits:
        words = set(terms(chunk.text.partition("\n\n")[2] or chunk.text))
        if per_document and per_doc.get(chunk.document_id, 0) >= per_document:
            continue
        if any(len(words & s) / (len(words | s) or 1) >= threshold for s in seen):
            continue
        kept.append((chunk, score))
        seen.append(words)
        per_doc[chunk.document_id] = per_doc.get(chunk.document_id, 0) + 1
        if len(kept) == top_k:
            break
    return kept


def highlights(query: str, text: str) -> list[list[int]]:
    """Character spans of the words in `text` that match a query term once analysed (stemmed)."""
    wanted = set(terms(query))
    return [[m.start(), m.end()] for m in _WORD.finditer(text) if wanted & set(terms(m.group()))]


def mmr(hits: list[tuple[Chunk, float]], top_k: int, diversity: float) -> list[tuple[Chunk, float]]:
    """Maximal marginal relevance: each pick trades score for novelty (term-set Jaccard to earlier picks)."""
    if not diversity or len(hits) < 2:
        return hits
    top = hits[0][1] or 1.0
    pool, picked = [(c, s, set(terms(c.text))) for c, s in hits], []

    def gain(item: tuple) -> float:
        novelty = max((len(item[2] & p[2]) / (len(item[2] | p[2]) or 1) for p in picked), default=0.0)
        return (1 - diversity) * item[1] / top - diversity * novelty

    while pool and len(picked) < top_k:
        picked.append(best := max(pool, key=gain))
        pool.remove(best)
    return [(c, s) for c, s, _ in picked]


class Scope(NamedTuple):
    spaces: list[str]
    principals: list[list[str]]  # every set must be granted
    filters: dict


def bm25(q: list[str], candidates: list[tuple[object, str, str, int]], n: int, avgdl: float,
         limit: int) -> list[tuple[object, float]]:
    """Rank (item, tiebreak, terms, length) candidates; df is counted over the candidates themselves."""
    tf = [[f" {terms_} ".count(f" {t} ") for t in q] for _, _, terms_, _ in candidates]
    idf = [math.log(1 + (n - d + 0.5) / (d + 0.5)) for d in (sum(1 for f in tf if f[i]) for i in range(len(q)))]
    scored = []
    for (item, tiebreak, _, length), freqs in zip(candidates, tf, strict=True):
        norm = K1 * (1 - B + B * length / (avgdl or 1.0))
        if score := sum(idf[i] * f * (K1 + 1) / (f + norm) for i, f in enumerate(freqs) if f):
            scored.append((score, tiebreak, item))
    return [(item, s) for s, _, item in heapq.nsmallest(limit, scored, key=lambda x: (-x[0], x[1]))]


def fuse(ranked: list[list[tuple[Chunk, float]]], top_k: int) -> list[tuple[Chunk, float]]:
    """Reciprocal-rank fusion of several ranked lists."""
    fused: dict[str, list] = {}
    for hits in ranked:
        for rank, (chunk, _) in enumerate(hits):
            entry = fused.setdefault(chunk.chunk_id, [chunk, 0.0])
            entry[1] += 1 / (RRF_K + rank + 1)
    best = heapq.nsmallest(top_k, fused.items(), key=lambda kv: (-kv[1][1], kv[0]))
    return [(chunk, score) for _, (chunk, score) in best]


class BaseStore(ABC):
    """A store fetches visible candidates; `search` decides keyword, vector or hybrid."""

    def search(self, query: str, vector: list[float] | None, spaces: list[str], principals: list[list[str]],
               filters: dict | None, top_k: int) -> list[tuple[Chunk, float]]:
        q = list(dict.fromkeys(terms(query)))
        if not q and vector is None:
            raise CXError("invalid_request", "query has no searchable terms")
        if not spaces:
            return []
        scope = Scope(spaces, principals, {k: v for k, v in (filters or {}).items() if v})
        pool = max(top_k * 4, 50) if q and vector is not None else top_k
        ranked = [hits for hits in (self._keyword(q, scope, pool) if q else None,
                                    self._semantic(vector, scope, pool) if vector is not None else None) if hits]
        if len(ranked) < 2:
            return ranked[0] if ranked else []
        return fuse(ranked, top_k)

    @abstractmethod
    def _keyword(self, q: list[str], scope: Scope, limit: int) -> list[tuple[Chunk, float]]: ...

    @abstractmethod
    def _semantic(self, vector: list[float], scope: Scope, limit: int) -> list[tuple[Chunk, float]]: ...

    @abstractmethod
    def upsert(self, chunks: list[Chunk], vectors: list[list[float]] | None = None) -> None: ...

    @abstractmethod
    def delete_document(self, space_id: str, document_id: str) -> int: ...

    @abstractmethod
    def chunks(self, spaces: list[str], principals: list[list[str]], *, document_id: str | None = None,
               chunk_id: str | None = None) -> list[Chunk]: ...

    def doc_hash(self, space_id: str, document_id: str) -> str | None:
        """Content hash of an indexed document, for incremental sync; an internal read, so unscoped."""
        found = self.chunks([space_id], [], document_id=document_id)
        return found[0].metadata.get("content_hash") if found else None

    def documents(self, space_id: str, source: str) -> set[str]:
        """Ids of the documents a connector source indexed in a space, so sync can drop the ones gone."""
        return {c.document_id for c in self.chunks([space_id], []) if c.metadata.get("source") == source}

    @abstractmethod
    def stats(self, space_id: str, principals: list[list[str]]) -> tuple[int, str | None]:
        """Document count and freshness as visible to the caller."""
