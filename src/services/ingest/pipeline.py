# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Write path: connectors → parser (by content type) → chunker (per space) → embedder → store."""

import json
import logging
import threading
from collections import defaultdict
from collections.abc import Callable
from datetime import UTC, datetime

from cx.api.v1.schemas import IngestRequest
from cx.core import plugins
from cx.core.config import Config, Space
from cx.core.model import Chunk, Chunker, Connector, Embedder, Parser, SourceDocument
from cx.db.crud import BaseStore
from cx.db.models import configure, index_text
from cx.guardrails.content import SecretsRedaction
from cx.providers.base import sha256
from cx.providers.files import FilesConnector
from cx.providers.resilience import public_url

log = logging.getLogger("cx")

BATCH = 256  # chunks per embedding call and write
DEFAULT_PARSERS = {"text/csv": "csv", "text/markdown": "markdown", "text/plain": "text", "text/x-code": "text",
                   "text/html": "html", "application/pdf": "docling",
                   "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docling"}


class Pipeline:
    def __init__(self, cfg: Config, store: BaseStore, embedder: Embedder | None = None):
        self.cfg, self.store, self.embedder = cfg, store, embedder
        self.parsers: dict[str, Parser] = {ct: plugins.load("parser", spec)
                                           for ct, spec in {**DEFAULT_PARSERS, **cfg.parsers}.items()}
        self.chunkers: dict[str, Chunker] = {sid: plugins.load("chunker", s.chunker) for sid, s in cfg.spaces.items()}
        self.contextualizer = plugins.load("contextualizer", cfg.contextualizer, cfg=cfg)
        self.extractor = plugins.load("extractor", cfg.extractor, cfg=cfg)
        self.summarizer = plugins.load("summarizer", cfg.summarizer, cfg=cfg)
        # Anything that changes how a document is indexed; "split-2" marks the semantic text splitter.
        self.version = json.dumps([cfg.analyzer, cfg.contextualizer, cfg.extractor, cfg.summarizer, "split-2"],
                                  sort_keys=True)
        self.status: dict[str, dict] = {}  # space -> last sync: when, chunks written, failed connectors
        self.changed: Callable[[], None] = lambda: None  # called after any write, e.g. to drop cached results
        self.buffer: list[Chunk] = []  # indexed chunks waiting for one batched embedding call
        self.lock = threading.RLock()  # one writer at a time, so pushes never land in a version a sync then drops
        configure(cfg.analyzer)

    def connectors(self, space: Space) -> list[Connector]:
        found = [FilesConnector(space.path)] if space.path else []
        return found + [plugins.load("connector", spec) for spec in space.connectors]

    def index(self, doc: SourceDocument, space_id: str, force: bool = False, known: dict | None = None) -> int:
        """Index one document; skipped when content, chunker and model are unchanged (unless forced). `known`
        holds the space's content hashes, fetched once per sync. Chunks are buffered until `flush`."""
        parser = self.parsers.get(doc.content_type)
        if parser is None:
            log.warning("no parser for %s (%s); skipped", doc.content_type, doc.document_id)
            return 0
        model = self.embedder.model_id if self.embedder else ""
        key = f"{doc.content_hash}:{model}:{self.cfg.spaces[space_id].chunker}:{self.version}"
        doc.content_hash = sha256(key.encode())
        known = self.store.hashes(space_id) if known is None else known
        if not force and known.get(doc.document_id) == doc.content_hash:
            return 0
        parsed = parser.parse(doc)
        chunks = self.chunkers[space_id].chunk(parsed, doc, space_id)
        if not chunks:
            self.store.delete_document(space_id, doc.document_id)
            self.changed()
            return 0
        if self.summarizer and (summary := self.summarizer.summary(doc, parsed)):
            first = chunks[0]
            chunks.append(Chunk(f"{first.chunk_id}s", doc.document_id, space_id, f"{doc.title} > Summary\n\n{summary}",
                                {**first.metadata, "heading_path": [doc.title, "Summary"]}, doc.acl, len(chunks)))
        graph = self.extractor.extract(doc, parsed)
        for c in chunks:
            c.metadata.update(graph, context=self.contextualizer.context(doc, parsed, c.text))
        self.buffer += chunks
        if len(self.buffer) >= BATCH:
            self.flush()
        return len(chunks)

    def flush(self) -> None:
        """Embed and write the buffered chunks: one embedding call per batch, not per document."""
        if self.buffer:
            chunks, self.buffer = self.buffer, []
            self.store.upsert(chunks, self.embedder.embed([index_text(c) for c in chunks]) if self.embedder else None)
            self.changed()

    def push(self, req: IngestRequest, source: str = "push") -> int:
        """Index a document pushed by a client or an event, through the same pipeline as connectors."""
        raw = req.content.encode()
        meta = {"last_updated": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"), **req.metadata,  # provenance last:
                "source": source, "source_url": f"cx://{req.space_id}/{req.document_id}"}  # a writer cannot forge it
        doc = SourceDocument(req.document_id, req.title or req.document_id, raw, req.content_type,
                             {"read": req.acl.read}, meta, sha256(raw + json.dumps(req.acl.read).encode()))
        with self.lock:
            written = self.index(doc, req.space_id)
            self.flush()
            return written

    def sync(self, force: bool = False, spaces: list[str] | None = None) -> int:
        """Incremental sync of every space (or the given ones); `force` re-indexes unchanged documents too.
        Deletions apply only when every connector of a source succeeded. With versioning, changes go to a new
        version that becomes active only if every connector succeeded; pinned (rolled-back) spaces are skipped."""
        with self.lock:
            return sum(self._sync(space, force) for space in self.cfg.spaces.values()
                       if spaces is None or space.space_id in spaces)

    def _sync(self, space: Space, force: bool) -> int:
        now, keep = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"), self.cfg.versions_keep
        if self.store.versions(space.space_id)["pinned"]:
            self.status[space.space_id] = {"synced_at": now, "pinned": True}
            return 0
        if keep:
            self.store.begin(space.space_id)
        seen, failed, written, known = defaultdict(set), set(), 0, self.store.hashes(space.space_id)
        for connector in self.connectors(space):
            try:
                for doc in connector.list_changes():
                    seen[connector.name].add(doc.document_id)
                    written += self.index(doc, space.space_id, force, known)
            except Exception as e:  # logged redacted: a provider error can quote a credentialed URL or header
                failed.add(connector.name)
                log.error("connector %s failed for space %s: %s", connector.name, space.space_id,
                          SecretsRedaction().apply(public_url(f"{type(e).__name__}: {e}"))[0])
        self.flush()
        for source, ids in seen.items():
            if source not in failed:
                for gone in self.store.documents(space.space_id, source) - ids:
                    self.store.delete_document(space.space_id, gone)
                    self.changed()
        version = self.store.finish(space.space_id, ok=not failed, keep=keep) if keep else None
        self.status[space.space_id] = {"synced_at": now, "chunks_written": written, "failed_connectors": sorted(failed),
                                       "version": version}
        return written

def sync(store: BaseStore, cfg: Config, embedder: Embedder | None = None) -> int:
    return Pipeline(cfg, store, embedder).sync()
