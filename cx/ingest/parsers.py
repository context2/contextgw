"""Parsers turn raw content into sections: {"title", "sections": [{"heading_path", "text"}]}."""
from __future__ import annotations

import csv
import io
import re
from html.parser import HTMLParser

from cx.core.model import SourceDocument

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
    content_types = ["text/markdown"]

    def parse(self, doc: SourceDocument) -> dict:
        return markdown_sections(_text(doc), doc.title)


class TextParser:
    content_types = ["text/plain", "text/x-code"]

    def parse(self, doc: SourceDocument) -> dict:
        text = _text(doc).strip()
        return {"title": doc.title, "sections": [{"heading_path": [doc.title], "text": text}] if text else []}


class _HtmlToMarkdown(HTMLParser):
    BLOCKS = {"p", "div", "br", "li", "tr", "table", "pre", "blockquote", "section", "article"}

    def __init__(self):
        super().__init__()
        self.out, self.skip = [], 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.skip += 1
        elif re.fullmatch(r"h[1-6]", tag):
            self.out.append("\n" + "#" * int(tag[1]) + " ")
        elif tag in self.BLOCKS:
            self.out.append("\n- " if tag == "li" else "\n")

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.skip -= 1
        elif re.fullmatch(r"h[1-6]", tag) or tag in self.BLOCKS:
            self.out.append("\n")

    def handle_data(self, data):
        if not self.skip:
            self.out.append(data)


class HtmlParser:
    content_types = ["text/html"]

    def parse(self, doc: SourceDocument) -> dict:
        converter = _HtmlToMarkdown()
        converter.feed(_text(doc))
        lines = (re.sub(r"[ \t]+", " ", line).strip() for line in "".join(converter.out).splitlines())
        return markdown_sections("\n".join(lines), doc.title)


class CsvParser:
    """Row groups with the column names attached, so tables are searchable as text too."""

    content_types = ["text/csv"]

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

    content_types = ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"]

    def parse(self, doc: SourceDocument) -> dict:
        from docling.datamodel.base_models import DocumentStream
        from docling.document_converter import DocumentConverter

        name = doc.metadata.get("path") or f"{doc.document_id}.pdf"
        result = DocumentConverter().convert(DocumentStream(name=name, stream=io.BytesIO(doc.content)))
        return markdown_sections(result.document.export_to_markdown(), doc.title)
