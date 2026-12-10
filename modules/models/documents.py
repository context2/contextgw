# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Document parsers: light PDF and Word text with no models (`documents` extra), and Docling running as its own
service (`docling-serve`), so layout, tables and OCR never put PyTorch inside the gateway."""
import io
import logging

from contextgw.core.config import resolve_env
from contextgw.core.model import ContextgwError, SourceDocument
from contextgw.providers import resilience
from contextgw.services.ingest.parsers import markdown_sections

log = logging.getLogger("contextgw")


class PdfParser:
    """The text layer of a PDF, one section per page, so a chunk's heading says which page it came from."""

    def __init__(self, max_pages: int = 500):
        self.max_pages = max_pages

    def parse(self, doc: SourceDocument) -> dict:
        import pypdfium2

        pdf = pypdfium2.PdfDocument(doc.content)
        try:
            pages = len(pdf)
            if pages > self.max_pages:
                log.warning("%s has %d pages; indexing the first %d", doc.document_id, pages, self.max_pages)
            sections = []
            for number in range(min(pages, self.max_pages)):
                text = pdf[number].get_textpage().get_text_range().strip()
                if text:
                    sections.append({"heading_path": [doc.title, f"Page {number + 1}"], "text": text})
        finally:
            pdf.close()
        if not sections:  # a scan: only OCR, such as docling-serve with ocr on, can read it
            log.warning("%s has no text layer; use the docling-serve parser with ocr to index it", doc.document_id)
        return {"title": doc.title, "sections": sections}


class DocxParser:
    """A Word file's paragraphs and tables, split at its Heading styles like Markdown."""

    def parse(self, doc: SourceDocument) -> dict:
        import docx

        word = docx.Document(io.BytesIO(doc.content))
        lines = []
        for block in word.element.body.iterchildren():
            tag = block.tag.rsplit("}", 1)[-1]
            if tag == "p":
                paragraph = docx.text.paragraph.Paragraph(block, word)
                text, style = paragraph.text.strip(), (paragraph.style.name if paragraph.style else "")
                level = style.removeprefix("Heading ").strip()
                lines.append(f"{'#' * int(level)} {text}" if text and level.isdigit() and int(level) <= 6 else text)
            elif tag == "tbl":
                table = docx.table.Table(block, word)
                lines += [" | ".join(cell.text.strip() for cell in row.cells) for row in table.rows]
        return markdown_sections("\n".join(lines), doc.title)


class DoclingServeParser:
    """Docling as a separate service: layout, tables and optional OCR, returned as Markdown."""

    def __init__(self, url: str, path: str = "/v1/convert/file", ocr: bool = False, tables: bool = True,
                 timeout: float = 300.0, api_key: str | None = None):
        self.endpoint = url.rstrip("/") + path
        self.ocr, self.tables, self.timeout = ocr, tables, timeout
        self.api_key = resolve_env(api_key) if api_key else None

    def parse(self, doc: SourceDocument) -> dict:
        name = doc.metadata.get("path") or doc.document_id
        form = {"to_formats": "md", "do_ocr": str(self.ocr).lower(), "do_table_structure": str(self.tables).lower(),
                "image_export_mode": "placeholder"}
        headers = {"X-Api-Key": self.api_key} if self.api_key else {}
        response = resilience.request("POST", self.endpoint, attempts=2, timeout=self.timeout, headers=headers,
                                      data=form, files={"files": (name, doc.content, doc.content_type)})
        if response.status_code >= 400:
            raise ContextgwError("unavailable", f"docling-serve answered {response.status_code} for {doc.document_id}")
        body = response.json()
        if body.get("status") not in ("success", "partial_success"):
            raise ContextgwError("unavailable",
                                 f"docling-serve could not convert {doc.document_id}: {body.get('errors')}")
        return markdown_sections((body.get("document") or {}).get("md_content") or "", doc.title)
