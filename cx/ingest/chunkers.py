"""Chunkers turn parsed sections into retrievable chunks, one strategy per kind of source."""
from __future__ import annotations

import hashlib
import re

from cx.core.model import Chunk, SourceDocument

_DEFINITION = re.compile(r"^(?:async\s+def|def|class|func|function|fn|export\s+\w+|public|private|interface|type)\b",
                         re.M)


def _windows(text: str, size: int, overlap: int) -> list[str]:
    if len(text) <= size:
        return [text]
    step = max(size - overlap, 1)
    return [text[i:i + size] for i in range(0, len(text) - overlap, step)]


class BaseChunker:
    applies_to: list[str] = []

    def __init__(self, max_chars: int = 1600, overlap: int = 200):
        self.max_chars, self.overlap = max_chars, overlap

    def chunk(self, parsed: dict, doc: SourceDocument, space_id: str) -> list[Chunk]:
        chunks: list[Chunk] = []
        for heading_path, body in self.units(parsed):
            head = " > ".join(heading_path) + "\n\n"
            for piece in _windows(body, max(self.max_chars - len(head), 200), self.overlap):
                seq = len(chunks)
                chunks.append(Chunk(
                    chunk_id="c_" + hashlib.sha1(f"{space_id}/{doc.document_id}/{seq}".encode()).hexdigest()[:12],
                    document_id=doc.document_id, space_id=space_id, text=head + piece,
                    metadata={**doc.metadata, "title": doc.title, "heading_path": heading_path,
                              "content_hash": doc.content_hash},
                    acl=doc.acl, seq=seq))
        return chunks

    def units(self, parsed: dict) -> list[tuple[list[str], str]]:
        return [(s["heading_path"], s["text"]) for s in parsed["sections"]]


class HeadingChunker(BaseChunker):
    """One chunk per heading section (docs, wikis, runbooks), split with overlap when long."""

    applies_to = ["markdown", "html", "confluence"]


class WholeChunker(BaseChunker):
    """The whole document as one unit (tickets, chat threads), split only when very long."""

    applies_to = ["tickets", "threads"]

    def __init__(self, max_chars: int = 8000, overlap: int = 400):
        super().__init__(max_chars, overlap)

    def units(self, parsed: dict) -> list[tuple[list[str], str]]:
        text = "\n\n".join(s["text"] for s in parsed["sections"])
        return [([parsed["title"]], text)] if text else []


class CodeChunker(BaseChunker):
    """One chunk per top-level definition, headed by its signature."""

    applies_to = ["code"]

    def __init__(self, max_chars: int = 2400, overlap: int = 0):
        super().__init__(max_chars, overlap)

    def units(self, parsed: dict) -> list[tuple[list[str], str]]:
        units = []
        for section in parsed["sections"]:
            text = section["text"]
            starts = [m.start() for m in _DEFINITION.finditer(text)] or [0]
            if starts[0] != 0:
                starts.insert(0, 0)
            for begin, end in zip(starts, [*starts[1:], len(text)], strict=True):
                if block := text[begin:end].strip():
                    units.append(([*section["heading_path"], block.splitlines()[0][:80]], block))
        return units
