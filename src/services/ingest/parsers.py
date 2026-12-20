# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Parsers turn raw content into sections: {"title", "sections": [{"heading_path", "text"}]}."""

import csv
import io
import re

from markdownify import markdownify

from contextgw.core.model import SourceDocument

_HEADING = re.compile(r"^(#{1,6})\s+(.+?)\s*#*\s*$")


def markdown_sections(text: str, title: str) -> dict:
    """Split on headings, tracking the heading path; headings inside code fences are ignored."""
    sections: list[dict] = []
    path: list[str] = []  # the headings above the current line, outermost first
    body: list[str] = []  # the current section's lines
    fenced = False

    def flush():
        content = "\n".join(body).strip()
        if content:
            sections.append({"heading_path": path[:] or [title], "text": content})

    for line in text.splitlines():
        if line.lstrip().startswith(("```", "~~~")):
            fenced = not fenced
        heading = None if fenced else _HEADING.match(line)
        if heading:
            flush()
            body = []
            level = len(heading.group(1))
            path = path[: level - 1] + [heading.group(2)]
        else:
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
        sections = [{"heading_path": [doc.title], "text": text}] if text else []
        return {"title": doc.title, "sections": sections}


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
