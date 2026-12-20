# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Agent memory: who owns a memory, how recall ranks it, how unused ones fade into digests, and the recall cache."""
import json
import logging
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import UTC, datetime
from uuid import uuid4

from contextgw.core.model import ISO, Chunk, ContextgwError, Principal
from contextgw.guardrails.content import guard
from contextgw.providers.cache import memoize
from contextgw.providers.memory import faded, importance, reinforce, stale, weight
from contextgw.services import memory

log = logging.getLogger("contextgw")
SOURCE_LIMIT = 300  # characters of the user's turn kept beside a memory, to show why it was stored


class Memories:
    def __init__(self, ctx):
        self.ctx = ctx
        self.pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="memory-capture")
        self.pending: list = []

    def owner(self, p: Principal) -> str:
        return memory.owner(p, self.ctx.cfg.memory_scope)

    def invalidate(self, owner: str) -> None:
        """Forget the cached recalls of one owner; every other owner's stay."""
        self.ctx._invalidate(owner)

    def remember(self, p: Principal, said: list[str], origin: str = "remember") -> dict:
        """Turn what the user said into memories: added, updated or deleted as the memory plugin decides."""
        c = self.ctx
        known = {chunk.chunk_id: chunk for chunk, _ in self.hits(p, " ".join(said), 10, touch=False)}
        done, rejected = [], 0
        for op in c.memory.plan(said, {memory_id: chunk.text for memory_id, chunk in known.items()}):
            kind, memory_id = op.get("op"), str(op.get("id"))
            text = str(op.get("text") or "").strip()
            if kind in ("add", "update") and text and importance(op.get("importance")) < c.cfg.memory_min_importance:
                continue  # not important enough to keep
            if text and c.cfg.memory_on_flag == "reject" and "possible_prompt_injection" in guard(
                    text, c.guardrails)[1]:
                c._record(("memory-write", False))
                rejected += 1
                continue
            if kind == "delete" and memory_id in known:
                c.store.delete_document(memory.SPACE, memory_id)
            elif text and kind in ("add", "update") and (kind == "add" or memory_id in known):
                memory_id = f"m_{uuid4().hex[:12]}" if kind == "add" else memory_id
                self.save(p, memory_id, text, op.get("importance"), origin, " ".join(said), known.get(memory_id))
            else:
                continue  # an unknown id, or nothing to write
            content = text or known[memory_id].text
            flags = guard(content, c.guardrails)[1]  # so an attempt to plant instructions in memory is visible
            done.append({"op": kind, "memory_id": memory_id, "content": content, "flags": flags})
        self.invalidate(self.owner(p))
        return {"memories": done, **({"rejected": rejected} if rejected else {})}

    def save(self, p: Principal, memory_id: str, text: str, rating, origin: str, source: str | None,
             old: Chunk | None = None, **extra) -> None:
        """Store one memory under the caller's single owner grant, keeping what an update must not lose."""
        metadata = {"source": "memory", "title": "memory", "last_updated": datetime.now(UTC).strftime(ISO),
                    "source_url": f"cx://memory/{memory_id}", "importance": importance(rating), "origin": origin,
                    **({"source_turn": source[:SOURCE_LIMIT]} if source and source != text else {}), **extra}
        if old:
            metadata |= {k: old.metadata[k] for k in ("pinned", "hits", "accessed") if k in old.metadata}
        chunk = Chunk(memory_id, memory_id, memory.SPACE, text, metadata, {"read": [self.owner(p)]})
        self.ctx.store.upsert([chunk], [self.ctx._embed(text)] if self.ctx.embedder else None)

    def capture(self, p: Principal, turn: str) -> None:
        """Remember a turn after the answer is sent, so the planner never slows the chat down."""
        self.pending = [f for f in self.pending if not f.done()]
        self.pending.append(self.pool.submit(self._capture, p, turn))

    def _capture(self, p: Principal, turn: str) -> None:
        try:
            self.remember(p, [turn], "auto")
        except Exception as e:  # a background failure has no caller to tell
            log.warning("memory capture failed: %s", type(e).__name__)

    def drain(self) -> None:
        """Wait for captures still running."""
        wait(self.pending)

    def recall(self, p: Principal, req) -> dict:
        """The caller's memories most relevant to `query`, or all of them, newest first; cached per owner."""
        c = self.ctx
        key = json.dumps(["recall", req.model_dump_json()])
        return memoize(c.cache, key, lambda: c._results(
            self.hits(p, req.query, min(req.top_k, c.cfg.max_top_k)), req.token_budget, req.query),
            scope=self.owner(p))

    def forget(self, p: Principal, memory_id: str | None) -> dict:
        """Delete one of the caller's memories, or every one of them when no id is given."""
        mine = self.ctx.store.chunks([memory.SPACE], [[self.owner(p)]], chunk_id=memory_id)
        if memory_id and not mine:
            raise ContextgwError("not_found", f"memory '{memory_id}' not found")
        for chunk in mine:
            self.ctx.store.delete_document(memory.SPACE, chunk.document_id)
        self.invalidate(self.owner(p))
        return {"forgotten": [chunk.chunk_id for chunk in mine]}

    def sweep(self, now: datetime, dry_run: bool = False) -> int:
        """Delete every owner's memories past the TTL, including owners who never read theirs again; how many."""
        c = self.ctx
        old = [k for k in c.store.chunks([memory.SPACE], []) if stale(k.metadata, now, c.cfg.memory_ttl_days)]
        if not dry_run:
            for document_id in {k.document_id for k in old}:
                c.store.delete_document(memory.SPACE, document_id)
            for grant in {k.acl["read"][0] for k in old}:
                self.invalidate(grant)
        return len({k.document_id for k in old})

    def pin(self, chunks: list[Chunk], pinned: bool) -> None:
        """Pin memories so they never fade or expire, or let them age again."""
        c = self.ctx
        fresh = [Chunk(k.chunk_id, k.document_id, k.space_id, k.text, {**k.metadata, "pinned": pinned}, k.acl, k.seq)
                 for k in chunks]
        c.store.upsert(fresh, [c._embed(k.text) for k in fresh] if c.embedder else None)
        c._invalidate()

    def hits(self, p: Principal, query: str | None, top_k: int, touch: bool = True) -> list[tuple[Chunk, float]]:
        """Only memories carrying the caller's owner grant are candidates, before any ranking."""
        c, owner, now = self.ctx, [[self.owner(p)]], datetime.now(UTC)
        half_life = c.cfg.memory_half_life_days
        if c.cfg.memory_ttl_days or half_life:
            self._prune(p, c.store.chunks([memory.SPACE], owner), now)
        if not query:
            newest = sorted(c.store.chunks([memory.SPACE], owner), key=lambda k: k.metadata["last_updated"],
                            reverse=True)
            return [(chunk, 1.0) for chunk in newest[:top_k]]
        found = c._freshen(c.store.search(query, c._embed(query, query=True), [memory.SPACE], owner, {}, top_k))
        ranked = sorted([(chunk, score * weight(chunk.metadata, now, half_life)) for chunk, score in found],
                        key=lambda hit: -hit[1])
        if half_life and touch:  # only a real recall reinforces; remember's duplicate lookup must not
            reinforce(c.store, c._embed if c.embedder else None, [chunk for chunk, _ in ranked], now)
        return ranked

    def _prune(self, p: Principal, chunks: list[Chunk], now: datetime) -> None:
        """Delete memories past the TTL, and fold the faded ones into one digest when the planner can write it."""
        c = self.ctx
        old = [k for k in chunks if stale(k.metadata, now, c.cfg.memory_ttl_days)]
        fading = [k for k in chunks if k not in old and faded(k.metadata, now, c.cfg.memory_half_life_days)]
        digest = getattr(c.memory, "digest", None)
        if digest and len(fading) > 1:
            try:
                if text := digest([k.text for k in fading]):
                    rating = max(k.metadata.get("importance", 0.5) for k in fading)
                    self.save(p, f"m_{uuid4().hex[:12]}", text, rating, "digest", None, digest=True)
            except ContextgwError:
                pass  # without a digest the faded memories are simply dropped
        for chunk in old + fading:
            c.store.delete_document(memory.SPACE, chunk.document_id)
        if old or fading:
            self.invalidate(self.owner(p))
