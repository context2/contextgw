# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Backend-neutral retrieval: tokenising, BM25, rank fusion, and the store contract. Backends only fetch candidates the
caller may see; ranking happens here, so every backend scores alike and hidden content never reaches the scorer."""

import heapq
import math
import re
import time
from abc import ABC, abstractmethod
from dataclasses import replace
from datetime import UTC, datetime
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


VERSIONS = "_versions"  # reserved space: one registry document per versioned space


def _logical(chunk: Chunk) -> Chunk:
    """A chunk as callers see it: in its space (`engineering`), never a version of it (`engineering@v3`)."""
    return replace(chunk, space_id=chunk.space_id.split("@", 1)[0]) if "@" in chunk.space_id else chunk


class BaseStore(ABC):
    """A store fetches visible candidates; `search` decides keyword, vector or hybrid. Callers always name a space;
    the store reads its active version (`space@vN`) and writes to the version a sync is building. Backends implement
    the underscored methods on those physical space ids."""

    def search(self, query: str, vector: list[float] | None, spaces: list[str], principals: list[list[str]],
               filters: dict | None, top_k: int) -> list[tuple[Chunk, float]]:
        q = list(dict.fromkeys(terms(query)))
        if not q and vector is None:
            raise CXError("invalid_request", "query has no searchable terms")
        if not spaces:
            return []
        scope = Scope([self._read(s) for s in spaces], principals, {k: v for k, v in (filters or {}).items() if v})
        pool = max(top_k * 4, 50) if q and vector is not None else top_k
        ranked = [hits for hits in (self._keyword(q, scope, pool) if q else None,
                                    self._semantic(vector, scope, pool) if vector is not None else None) if hits]
        hits = fuse(ranked, top_k) if len(ranked) > 1 else ranked[0] if ranked else []
        return [(_logical(c), score) for c, score in hits]

    def upsert(self, chunks: list[Chunk], vectors: list[list[float]] | None = None) -> None:
        self._upsert([replace(c, space_id=self._write(c.space_id)) for c in chunks], vectors)

    def delete_document(self, space_id: str, document_id: str) -> int:
        return self._delete(self._write(space_id), document_id)

    def chunks(self, spaces: list[str], principals: list[list[str]], *, document_id: str | None = None,
               chunk_id: str | None = None) -> list[Chunk]:
        found = self._chunks([self._read(s) for s in spaces], principals, document_id, chunk_id) if spaces else []
        return [_logical(c) for c in found]

    def stats(self, space_id: str, principals: list[list[str]]) -> tuple[int, str | None]:
        """Document count and freshness as visible to the caller."""
        return self._stats(self._read(space_id), principals)

    def hashes(self, space_id: str) -> dict[str, str | None]:
        """Each indexed document's content hash, in one query, for incremental sync; an internal read, so unscoped."""
        return {doc: h for doc, (h, _) in self._docs(self._view(space_id)).items()}

    def documents(self, space_id: str, source: str) -> set[str]:
        """Ids of the documents a connector source indexed in a space, so sync can drop the ones gone."""
        return {doc for doc, (_, src) in self._docs(self._view(space_id)).items() if src == source}

    def linked(self, spaces: list[str], principals: list[list[str]], entities: set[str]) -> set[str]:
        """Documents the caller may read that mention any of `entities`, found by the database, not a scan."""
        return self._linked([self._read(s) for s in spaces], principals, sorted(entities)) if spaces else set()

    # Versions: a sync builds `space@vN+1` from the active version, then activates it only if every connector succeeded

    def _state(self) -> dict:
        """What callers read (reloaded every few seconds, so other replicas' changes arrive), and what a sync builds."""
        st = self.__dict__.setdefault("_versions", {"active": {}, "building": {}, "pending": {}, "loaded": -60.0})
        if time.monotonic() - st["loaded"] > 5 and not st["building"] and not st["pending"]:
            st["active"] = {c.document_id: f"{c.document_id}@{c.metadata['active']}"
                            for c in self._chunks([VERSIONS], []) if c.metadata.get("active")}
            st["loaded"] = time.monotonic()
        return st

    def _read(self, space: str) -> str:
        return self._state()["active"].get(space, space)

    def _view(self, space: str) -> str:
        return self._state()["building"].get(space) or self._read(space)

    def _write(self, space: str) -> str:
        st = self._state()
        if space in st["pending"]:  # the build's first write: copy the active version forward
            self._copy(self._read(space), st["pending"][space])
            st["building"][space] = st["pending"].pop(space)
        return self._view(space)

    def versions(self, space: str) -> dict:
        """The space's registry: the active version, whether syncs are paused (`pinned`), and every kept version."""
        found = self._chunks([VERSIONS], [], space)
        return found[0].metadata if found else {"active": None, "pinned": False, "versions": []}

    def _save(self, space: str, record: dict) -> dict:
        self._upsert([Chunk(f"versions:{space}", space, VERSIONS, space, record, {"read": []})])
        self._state()["active"][space] = f"{space}@{record['active']}" if record["active"] else space
        return record

    def begin(self, space: str) -> None:
        """Start the space's next version. Nothing is copied unless the sync writes something."""
        n = max((int(v["version"][1:]) for v in self.versions(space)["versions"]), default=0)
        self._state()["pending"][space] = f"{space}@v{n + 1}"

    def finish(self, space: str, ok: bool, keep: int) -> str | None:
        """Activate the version the sync built (or drop it if a connector failed), then prune to `keep` versions;
        labelled versions are never pruned. Returns the new version, if one was made."""
        st = self._state()
        st["pending"].pop(space, None)
        if not (built := st["building"].pop(space, None)):
            return None  # nothing changed, so no new version
        if not ok:
            self._delete(built)
            return None
        record, before = self.versions(space), self._read(space)
        record["active"] = built.split("@")[1]
        record["versions"].append({"version": record["active"], "label": None, "documents": self._stats(built, [])[0],
                                   "created": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")})
        unlabeled = [v for v in record["versions"] if not v["label"] and v["version"] != record["active"]]
        pruned = unlabeled[:max(len(unlabeled) - keep + 1, 0)]
        record["versions"] = [v for v in record["versions"] if v not in pruned]
        self._save(space, record)
        for gone in [before] * (before == space) + [f"{space}@{v['version']}" for v in pruned]:
            self._delete(gone)  # after activation, so readers never see an empty space
        return record["active"]

    def snapshot(self, space: str, label: str) -> dict:
        """Freeze the current content as a labelled version that is never pruned; work continues on a copy."""
        for _ in range(1 if self.versions(space)["active"] else 2):  # an unversioned space first becomes v1
            frozen = self.versions(space)["active"]
            self.begin(space)
            self._write(space)
            self.finish(space, ok=True, keep=10**6)
        record = self.versions(space)
        next(v for v in record["versions"] if v["version"] == frozen)["label"] = label
        return self._save(space, record)

    def rollback(self, space: str, version: str) -> dict:
        """Serve an earlier version again, and pin the space so syncs leave it alone until `resume`."""
        record = self.versions(space)
        if version not in {v["version"] for v in record["versions"]}:
            raise CXError("not_found", f"space '{space}' has no version '{version}'")
        return self._save(space, record | {"active": version, "pinned": True})

    def resume(self, space: str) -> dict:
        """Let syncs update a pinned space again; the next one builds on the version being served."""
        return self._save(space, self.versions(space) | {"pinned": False})

    # Backend operations, on physical space ids

    @abstractmethod
    def _keyword(self, q: list[str], scope: Scope, limit: int) -> list[tuple[Chunk, float]]: ...

    @abstractmethod
    def _semantic(self, vector: list[float], scope: Scope, limit: int) -> list[tuple[Chunk, float]]: ...

    @abstractmethod
    def _upsert(self, chunks: list[Chunk], vectors: list[list[float]] | None = None) -> None: ...

    @abstractmethod
    def _delete(self, space_id: str, document_id: str | None = None) -> int:
        """Delete one document, or the whole space when no document is given; returns chunks deleted."""

    @abstractmethod
    def _copy(self, src: str, dst: str) -> None:
        """Copy every chunk of `src`, with grants and vectors, under the space id `dst`."""

    @abstractmethod
    def _chunks(self, spaces: list[str], principals: list[list[str]], document_id: str | None = None,
                chunk_id: str | None = None) -> list[Chunk]: ...

    @abstractmethod
    def _stats(self, space_id: str, principals: list[list[str]]) -> tuple[int, str | None]: ...

    @abstractmethod
    def _docs(self, space_id: str) -> dict[str, tuple[str | None, str | None]]:
        """document id -> (content hash, source), from each document's first chunk."""

    @abstractmethod
    def _linked(self, spaces: list[str], principals: list[list[str]], entities: list[str]) -> set[str]: ...
