# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Write path: connectors → parser (by content type) → chunker (per space) → embedder → store."""
from __future__ import annotations

import json
import logging
from collections import defaultdict
from datetime import UTC, datetime

from cxd.api.v1.schemas import IngestRequest
from cxd.core import plugins
from cxd.core.config import Config, Space
from cxd.core.model import Chunker, Connector, Embedder, Parser, SourceDocument
from cxd.db.crud import BaseStore
from cxd.db.models import configure, index_text
from cxd.services.ingest.connectors import FilesConnector, sha256

log = logging.getLogger("cx")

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
        self.version = json.dumps([cfg.analyzer, cfg.contextualizer, cfg.extractor], sort_keys=True)
        configure(cfg.analyzer)

    def connectors(self, space: Space) -> list[Connector]:
        found = [FilesConnector(space.path)] if space.path else []
        return found + [plugins.load("connector", spec) for spec in space.connectors]

    def index(self, doc: SourceDocument, space_id: str) -> int:
        """Index one document; skipped when content, chunker and model are unchanged. Returns chunks written."""
        parser = self.parsers.get(doc.content_type)
        if parser is None:
            log.warning("no parser for %s (%s); skipped", doc.content_type, doc.document_id)
            return 0
        model = self.embedder.model_id if self.embedder else ""
        key = f"{doc.content_hash}:{model}:{self.cfg.spaces[space_id].chunker}:{self.version}"
        doc.content_hash = sha256(key.encode())
        if self.store.doc_hash(space_id, doc.document_id) == doc.content_hash:
            return 0
        parsed = parser.parse(doc)
        chunks = self.chunkers[space_id].chunk(parsed, doc, space_id)
        if not chunks:
            self.store.delete_document(space_id, doc.document_id)
            return 0
        graph = self.extractor.extract(doc, parsed)
        for c in chunks:
            c.metadata.update(graph, context=self.contextualizer.context(doc, parsed, c.text))
        self.store.upsert(chunks, self.embedder.embed([index_text(c) for c in chunks]) if self.embedder else None)
        return len(chunks)

    def push(self, req: IngestRequest, source: str = "push") -> int:
        """Index a document pushed by a client or an event, through the same pipeline as connectors."""
        raw = req.content.encode()
        meta = {"source": source, "last_updated": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "source_url": f"cx://{req.space_id}/{req.document_id}", **req.metadata}
        doc = SourceDocument(req.document_id, req.title or req.document_id, raw, req.content_type,
                             {"read": req.acl.read}, meta, sha256(raw + json.dumps(req.acl.read).encode()))
        return self.index(doc, req.space_id)

    def sync(self) -> int:
        """Incremental sync of every space. Deletions apply only when every connector of a source succeeded."""
        written = 0
        for space in self.cfg.spaces.values():
            seen, failed = defaultdict(set), set()
            for connector in self.connectors(space):
                try:
                    for doc in connector.list_changes():
                        seen[connector.name].add(doc.document_id)
                        written += self.index(doc, space.space_id)
                except Exception:
                    failed.add(connector.name)
                    log.exception("connector %s failed for space %s", connector.name, space.space_id)
            for source, ids in seen.items():
                if source not in failed:
                    for gone in self.store.documents(space.space_id, source) - ids:
                        self.store.delete_document(space.space_id, gone)
        return written


def sync(store: BaseStore, cfg: Config, embedder: Embedder | None = None) -> int:
    return Pipeline(cfg, store, embedder).sync()
