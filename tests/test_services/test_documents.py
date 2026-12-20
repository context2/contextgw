# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Document parsing: light PDF and Word text, Docling as a service, and one bad file never blocking a sync."""
import io

import pytest

from contextgw.core import plugins
from contextgw.core.model import ContextgwError, SourceDocument
from contextgw.services.ingest.pipeline import DOCX


def source(content: bytes, content_type: str, name: str = "report") -> SourceDocument:
    return SourceDocument(document_id=name, title=name.title(), content=content, content_type=content_type,
                          acl={"read": ["*"]}, metadata={"path": f"{name}.bin"}, content_hash="h")


def one_page_pdf(text: str) -> bytes:
    """A minimal PDF with one line of Helvetica text; pdfium rebuilds the missing cross-reference table."""
    stream = f"BT /F1 18 Tf 20 60 Td ({text}) Tj ET".encode()
    return (b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n"
            b"2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n"
            b"3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 144]/Contents 4 0 R"
            b"/Resources<</Font<</F1 5 0 R>>>>>>endobj\n"
            b"4 0 obj<</Length " + str(len(stream)).encode() + b">>stream\n" + stream + b"\nendstream endobj\n"
            b"5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n")


def test_docx_keeps_headings_and_tables():
    docx = pytest.importorskip("docx")
    word = docx.Document()
    word.add_heading("Rollback", level=1)
    word.add_paragraph("Run make rollback with the previous tag.")
    table = word.add_table(rows=1, cols=2)
    table.rows[0].cells[0].text, table.rows[0].cells[1].text = "env", "prod"
    out = io.BytesIO()
    word.save(out)
    sections = plugins.load("parser", "docx").parse(source(out.getvalue(), DOCX))["sections"]
    assert sections[0]["heading_path"] == ["Rollback"]
    assert "make rollback" in sections[0]["text"] and "env | prod" in sections[0]["text"]


def test_pdf_is_one_section_per_page():
    pytest.importorskip("pypdfium2")
    parsed = plugins.load("parser", "pdf").parse(source(one_page_pdf("Roll back now"), "application/pdf"))
    assert [s["heading_path"] for s in parsed["sections"]] == [["Report", "Page 1"]]
    assert "Roll back now" in parsed["sections"][0]["text"]


def test_docling_serve_returns_markdown_sections(stub):
    stub.routes["/v1/convert/file"] = (200, {"Content-Type": "application/json"},
                                       {"status": "success", "document": {"md_content": "# Plan\n\nShip it."}})
    parser = plugins.load("parser", {"type": "docling-serve", "url": stub.url})
    parsed = parser.parse(source(b"%PDF-1.4", "application/pdf"))
    assert parsed["sections"] == [{"heading_path": ["Plan"], "text": "Ship it."}]
    assert stub.hits("/v1/convert/file") == 1


def test_docling_serve_failure_is_an_error(stub):
    failed = {"status": "failure", "errors": ["x"]}
    stub.routes["/v1/convert/file"] = (200, {"Content-Type": "application/json"}, failed)
    with pytest.raises(ContextgwError):
        plugins.load("parser", {"type": "docling-serve", "url": stub.url}).parse(source(b"x", "application/pdf"))


def test_an_unparseable_file_does_not_fail_the_sync(ctx):
    class Broken:
        def parse(self, doc):
            raise ValueError("corrupt")

    ctx.pipeline.parsers["application/pdf"] = Broken()
    assert ctx.pipeline.index(source(b"%PDF", "application/pdf"), "engineering") == 0
    assert ctx.pipeline.unparsed["engineering"] == {"report"}
