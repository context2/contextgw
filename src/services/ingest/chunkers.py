# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Chunkers turn parsed sections into retrievable chunks, one strategy per kind of source."""

import hashlib
import re

from semantic_text_splitter import TextSplitter

from contextgw.core.model import Chunk, SourceDocument

_DEFINITION = re.compile(r"^(?:async\s+def|def|class|func|function|fn|export\s+\w+|public|private|interface|type)\b",
                         re.MULTILINE)


def chunk_id(space_id: str, document_id: str, seq: int) -> str:
    """Stable per space, document and position, so ids survive re-indexing and version copies."""
    return "c_" + hashlib.sha1(f"{space_id}/{document_id}/{seq}".encode()).hexdigest()[:12]


class BaseChunker:
    def __init__(self, max_chars: int = 1600, overlap: int = 200):
        self.max_chars = max_chars
        self.overlap = overlap

    def chunk(self, parsed: dict, doc: SourceDocument, space_id: str) -> list[Chunk]:
        chunks: list[Chunk] = []
        for heading_path, body in self.units(parsed):
            head = " > ".join(heading_path) + "\n\n"
            size = max(self.max_chars - len(head), 200)
            splitter = TextSplitter(size, overlap=min(self.overlap, size // 2))  # paragraphs, sentences, then words
            for piece in splitter.chunks(body):
                seq = len(chunks)
                metadata = {**doc.metadata, "title": doc.title, "heading_path": heading_path,
                            "content_hash": doc.content_hash}
                chunks.append(Chunk(chunk_id(space_id, doc.document_id, seq), doc.document_id, space_id,
                                    head + piece, metadata, doc.acl, seq))
        return chunks

    def units(self, parsed: dict) -> list[tuple[list[str], str]]:
        return [(s["heading_path"], s["text"]) for s in parsed["sections"]]


class HeadingChunker(BaseChunker):
    """One chunk per heading section (docs, wikis, runbooks), split with overlap when long."""


class WholeChunker(BaseChunker):
    """The whole document as one unit (tickets, chat threads), split only when very long."""

    def __init__(self, max_chars: int = 8000, overlap: int = 400):
        super().__init__(max_chars, overlap)

    def units(self, parsed: dict) -> list[tuple[list[str], str]]:
        text = "\n\n".join(s["text"] for s in parsed["sections"])
        if not text:
            return []
        return [([parsed["title"]], text)]


class CodeChunker(BaseChunker):
    """One chunk per top-level definition, headed by its signature."""

    def __init__(self, max_chars: int = 2400, overlap: int = 0):
        super().__init__(max_chars, overlap)

    def units(self, parsed: dict) -> list[tuple[list[str], str]]:
        units = []
        for section in parsed["sections"]:
            text = section["text"]
            starts = sorted({0, *(m.start() for m in _DEFINITION.finditer(text))})  # anything before the first too
            ends = [*starts[1:], len(text)]
            for begin, end in zip(starts, ends, strict=True):
                block = text[begin:end].strip()
                if not block:
                    continue
                signature = block.splitlines()[0][:80]
                units.append(([*section["heading_path"], signature], block))
        return units
