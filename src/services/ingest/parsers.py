# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Parsers turn raw content into sections: {"title", "sections": [{"heading_path", "text"}]}."""

import csv
import io
import re

from markdownify import markdownify

from cxd.core.model import SourceDocument

_HEADING = re.compile(r"^(#{1,6})\s+(.+?)\s*#*\s*$")


def markdown_sections(text: str, title: str) -> dict:
    """Split on headings, tracking the heading path; headings inside code fences are ignored."""
    sections, path, body, fenced = [], [], [], False

    def flush():
        if "".join(body).strip():
            sections.append({"heading_path": path[:] or [title], "text": "\n".join(body).strip()})

    for line in text.splitlines():
        if line.lstrip().startswith(("```", "~~~")):
            fenced = not fenced
        if not fenced and (m := _HEADING.match(line)):
            flush()
            body, level = [], len(m.group(1))
            path = path[: level - 1] + [m.group(2)]
            continue
        body.append(line)
    flush()
    return {"title": title, "sections": sections}


def _text(doc: SourceDocument) -> str:
    return doc.content.decode("utf-8", errors="replace")


class MarkdownParser:
    def parse(self, doc: SourceDocument) -> dict:
        return markdown_sections(_text(doc), doc.title)


class TextParser:
    def parse(self, doc: SourceDocument) -> dict:
        text = _text(doc).strip()
        return {"title": doc.title, "sections": [{"heading_path": [doc.title], "text": text}] if text else []}


class HtmlParser:
    """HTML to Markdown (scripts and styles dropped), then split on headings like Markdown."""

    def parse(self, doc: SourceDocument) -> dict:
        return markdown_sections(markdownify(_text(doc), heading_style="ATX"), doc.title)


class CsvParser:
    """Row groups with the column names attached, so tables are searchable as text too."""

    def __init__(self, rows_per_section: int = 25):
        self.rows = rows_per_section

    def parse(self, doc: SourceDocument) -> dict:
        reader = list(csv.reader(io.StringIO(_text(doc))))
        if not reader:
            return {"title": doc.title, "sections": []}
        header, rows = reader[0], reader[1:]
        sections = []
        for start in range(0, len(rows), self.rows):
            group = rows[start:start + self.rows]
            lines = ["; ".join(f"{h}={v}" for h, v in zip(header, row, strict=False)) for row in group]
            sections.append({"heading_path": [doc.title, f"rows {start + 1}-{start + len(lines)}"],
                             "text": f"columns: {', '.join(header)}\n" + "\n".join(lines)})
        return {"title": doc.title, "sections": sections}


class DoclingParser:
    """Layout-aware parsing of PDF and Office files (optional `docling` extra)."""

    def parse(self, doc: SourceDocument) -> dict:
        from docling.datamodel.base_models import DocumentStream
        from docling.document_converter import DocumentConverter

        name = doc.metadata.get("path") or f"{doc.document_id}.pdf"
        result = DocumentConverter().convert(DocumentStream(name=name, stream=io.BytesIO(doc.content)))
        return markdown_sections(result.document.export_to_markdown(), doc.title)
