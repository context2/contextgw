# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Write path: connectors → parser (by content type) → chunker (per space) → embedder → store."""

import json
import logging
import threading
from collections import defaultdict
from collections.abc import Callable
from datetime import UTC, datetime

from contextgw.api.v1.schemas import IngestRequest
from contextgw.core import plugins
from contextgw.core.config import Config, Space
from contextgw.core.model import ISO, Chunk, Chunker, Connector, Embedder, Parser, SourceDocument
from contextgw.db.crud import BaseStore
from contextgw.db.models import configure, index_text
from contextgw.guardrails.content import SecretsRedaction, guard
from contextgw.providers.base import sha256
from contextgw.providers.files import FilesConnector
from contextgw.providers.resilience import public_url

log = logging.getLogger("contextgw")

BATCH = 256  # chunks per embedding call and write
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
DEFAULT_PARSERS = {"text/csv": "csv", "text/markdown": "markdown", "text/plain": "text", "text/x-code": "text",
                   "text/html": "html", "application/pdf": "pdf", DOCX: "docx"}


def index_version(cfg: Config) -> str:
    """Anything that changes how a document is indexed; "split-2" marks the semantic text splitter."""
    parts = [cfg.analyzer, cfg.contextualizer, cfg.extractor, cfg.summarizer, "split-2"]
    if cfg.parsers:  # a parser chosen for a file type changes what its documents are indexed as
        parts.append(cfg.parsers)
    if cfg.ingest_on_flag == "quarantine":  # a changed scan re-reads every document
        parts.append([cfg.guardrails, {sid: s.guardrails for sid, s in cfg.spaces.items()}])
    return json.dumps(parts, sort_keys=True)


class Unavailable:
    """A parser whose module is missing or blocked: the gateway still starts, and each file of its type fails to parse
    (keeping its last indexed copy) until the module is updated."""

    def __init__(self, reason: str):
        self.reason = reason

    def parse(self, doc):
        raise plugins.NotInstalled(self.reason)


def load_parsers(specs: dict) -> dict[str, Parser]:
    """content type -> parser, with a stand-in for one whose module cannot load, so one module never stops startup."""
    parsers = {}
    for kind, spec in specs.items():
        try:
            parsers[kind] = plugins.load("parser", spec)
        except plugins.NotInstalled as e:
            log.error("parser for %s unavailable: %s", kind, e)
            parsers[kind] = Unavailable(str(e))
    return parsers


class Pipeline:
    def __init__(self, cfg: Config, store: BaseStore, embedder: Embedder | None = None):
        self.cfg = cfg
        self.store = store
        self.embedder = embedder
        parsers = {**DEFAULT_PARSERS, **cfg.parsers}  # content type -> parser spec
        self.parsers: dict[str, Parser] = load_parsers(parsers)
        self.unparsed: dict[str, set[str]] = {}  # space -> documents whose last parse failed
        self.quarantined: dict[str, set[str]] = {}  # space -> documents with chunks held back at the last sync
        self.scanners: dict[str, list] = {}  # space -> guardrails run before indexing
        self.chunkers: dict[str, Chunker] = {sid: plugins.load("chunker", s.chunker) for sid, s in cfg.spaces.items()}
        self.contextualizer = plugins.load("contextualizer", cfg.contextualizer, cfg=cfg)
        self.extractor = plugins.load("extractor", cfg.extractor, cfg=cfg)
        self.summarizer = plugins.load("summarizer", cfg.summarizer, cfg=cfg)
        self.version = index_version(cfg)
        self.status: dict[str, dict] = {}  # space -> last sync: when, chunks written, failed connectors
        self.changed: Callable[[], None] = lambda: None  # called after any write, e.g. to drop cached results
        self.buffer: list[Chunk] = []  # indexed chunks waiting for one batched embedding call
        self.lock = threading.RLock()  # one writer at a time, so pushes never land in a version a sync then drops
        configure(cfg.analyzer)

    def connectors(self, space: Space, missing: dict[str, str] | None = None) -> list[Connector]:
        """The space's connectors. One whose marketplace module is not installed is left out and recorded in `missing`
        (source -> module), so its source counts as failed: nothing it indexed is deleted, and the others still sync."""
        found: list[Connector] = [FilesConnector(space.path)] if space.path else []
        for spec in space.connectors:
            try:
                found.append(plugins.load("connector", spec))
            except plugins.NotInstalled as e:
                kind = spec if isinstance(spec, str) else spec.get("type")
                name = spec if isinstance(spec, str) else spec.get("name") or kind
                log.error("space %s: %s", space.space_id, e)
                if missing is not None:
                    missing[name] = plugins.MARKETPLACE.get(("connector", kind), kind)
        return found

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
        known = self.store.hashes(space_id, doc.document_id) if known is None else known  # one push: one row
        if not force and known.get(doc.document_id) == doc.content_hash:
            return 0
        try:
            parsed = parser.parse(doc)
        except Exception as e:  # one unreadable file keeps its last indexed copy and never blocks the rest
            log.warning("could not parse %s in %s: %s", doc.document_id, space_id, type(e).__name__)
            self.unparsed.setdefault(space_id, set()).add(doc.document_id)
            return 0
        chunks = list(self.chunkers[space_id].chunk(parsed, doc, space_id))
        if self.cfg.ingest_on_flag == "quarantine":
            chunks = self._admit(chunks, doc.document_id, space_id)
        if not chunks:
            self.store.delete_document(space_id, doc.document_id)
            self.changed()
            return 0
        summary = self.summarizer.summary(doc, parsed) if self.summarizer else ""
        if summary:
            first = chunks[0]
            metadata = {**first.metadata, "heading_path": [doc.title, "Summary"]}
            chunks.append(Chunk(f"{first.chunk_id}s", doc.document_id, space_id, f"{doc.title} > Summary\n\n{summary}",
                                metadata, doc.acl, len(chunks)))
        graph = self.extractor.extract(doc, parsed)
        for c in chunks:
            c.metadata.update(graph, context=self.contextualizer.context(doc, parsed, c.text))
        self.buffer += chunks
        if len(self.buffer) >= BATCH:
            self.flush()
        return len(chunks)

    def _admit(self, chunks: list[Chunk], document_id: str, space_id: str) -> list[Chunk]:
        """The chunks no guardrail flags as prompt injection; the others are never indexed."""
        if space_id not in self.scanners:
            specs = [*self.cfg.guardrails, *self.cfg.spaces[space_id].guardrails, "prompt-injection-scan"]
            self.scanners[space_id] = [plugins.load("guardrail", g) for g in specs]
        chain = self.scanners[space_id]
        clean = [c for c in chunks if "possible_prompt_injection" not in guard(c.text, chain)[1]]
        if len(clean) < len(chunks):
            log.warning("quarantined %d chunks of %s in %s", len(chunks) - len(clean), document_id, space_id)
            self.quarantined.setdefault(space_id, set()).add(document_id)
        return clean

    def rescan(self) -> bool:
        """After a guardrail change: ingest scanners load again and the index version follows. True when indexing
        changed (quarantine is on), so spaces should index again."""
        with self.lock:
            self.scanners.clear()
            before, self.version = self.version, index_version(self.cfg)
        return before != self.version

    def flush(self) -> None:
        """Embed and write the buffered chunks: one embedding call per batch, not per document."""
        if not self.buffer:
            return
        chunks = self.buffer
        self.buffer = []
        vectors = self.embedder.embed([index_text(c) for c in chunks]) if self.embedder else None
        self.store.upsert(chunks, vectors)
        self.changed()

    def push(self, req: IngestRequest, source: str = "push") -> int:
        """Index a document pushed by a client or an event, through the same pipeline as connectors."""
        raw = req.content.encode()
        metadata = {"last_updated": datetime.now(UTC).strftime(ISO), **req.metadata}
        # Provenance is set last, so a writer's metadata cannot forge it.
        metadata["source"] = source
        metadata["source_url"] = f"cx://{req.space_id}/{req.document_id}"
        content_hash = sha256(raw + json.dumps(req.acl.read).encode())  # an ACL change alone re-indexes too
        doc = SourceDocument(req.document_id, req.title or req.document_id, raw, req.content_type,
                             {"read": req.acl.read}, metadata, content_hash)
        with self.lock:
            written = self.index(doc, req.space_id)
            self.flush()
            return written

    def sync(self, force: bool = False, spaces: list[str] | None = None) -> int:
        """Incremental sync of every space (or the given ones); `force` re-indexes unchanged documents too.
        Deletions apply only when every connector of a source succeeded. With versioning, changes go to a new
        version that becomes active only if every connector succeeded; pinned (rolled-back) spaces are skipped."""
        chosen = [s for s in self.cfg.spaces.values() if spaces is None or s.space_id in spaces]
        written = 0
        with self.lock:
            for space in chosen:  # one space failing never stops the others
                try:
                    written += self._sync(space, force)
                except Exception as e:
                    log.exception("sync of space %s failed", space.space_id)
                    self.status[space.space_id] = {"synced_at": datetime.now(UTC).strftime(ISO),
                                                   "error": type(e).__name__}
        return written

    def _sync(self, space: Space, force: bool) -> int:
        now = datetime.now(UTC).strftime(ISO)
        keep = self.cfg.versions_keep
        if self.store.versions(space.space_id)["pinned"]:
            self.status[space.space_id] = {"synced_at": now, "pinned": True}
            return 0
        if keep:
            self.store.begin(space.space_id)
        try:
            return self._build(space, force, now, keep)
        except Exception:
            if keep:  # drop the half-built version, so the next sync and every write start clean
                self.store.finish(space.space_id, ok=False, keep=keep)
            raise

    def _build(self, space: Space, force: bool, now: str, keep: int) -> int:
        seen: dict[str, set[str]] = defaultdict(set)  # connector -> document ids it listed
        failed: set[str] = set()
        written = 0
        known = self.store.hashes(space.space_id)
        self.unparsed.pop(space.space_id, None)
        self.quarantined.pop(space.space_id, None)
        missing: dict[str, str] = {}
        connectors = self.connectors(space, missing)
        failed |= set(missing)
        for connector in connectors:
            listed = seen[connector.name]  # an empty listing counts too, so a source emptied out is pruned
            try:
                for doc in connector.list_changes():
                    listed.add(doc.document_id)
                    written += self.index(doc, space.space_id, force, known)
            except Exception as e:  # logged redacted: a provider error can quote a credentialed URL or header
                failed.add(connector.name)
                reason, _ = SecretsRedaction().apply(public_url(f"{type(e).__name__}: {e}"))
                log.error("connector %s failed for space %s: %s", connector.name, space.space_id, reason)
        self.flush()
        for source, listed in seen.items():
            if source in failed:
                continue  # a partial listing must never delete documents
            for gone in self.store.documents(space.space_id, source) - listed:
                self.store.delete_document(space.space_id, gone)
                self.changed()
        version = None
        if keep:
            version = self.store.finish(space.space_id, ok=not failed, keep=keep)
        self.status[space.space_id] = {"synced_at": now, "chunks_written": written, "failed_connectors": sorted(failed),
                                       "unparsed": sorted(self.unparsed.get(space.space_id, ())), "version": version}
        if missing:
            self.status[space.space_id]["not_installed"] = missing  # source -> the module to install
        if held := self.quarantined.get(space.space_id):
            self.status[space.space_id]["quarantined"] = sorted(held)
        return written


def sync(store: BaseStore, cfg: Config, embedder: Embedder | None = None) -> int:
    return Pipeline(cfg, store, embedder).sync()
