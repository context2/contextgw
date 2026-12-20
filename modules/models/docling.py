# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Layout-aware parsing of PDF and Office files with Docling (`docling` extra)."""
import io

from contextgw.core.model import SourceDocument
from contextgw.services.ingest.parsers import markdown_sections


class DoclingParser:
    """Layout-aware parsing of PDF and Office files (optional `docling` extra)."""

    def parse(self, doc: SourceDocument) -> dict:
        from docling.datamodel.base_models import DocumentStream
        from docling.document_converter import DocumentConverter

        name = doc.metadata.get("path") or f"{doc.document_id}.pdf"
        result = DocumentConverter().convert(DocumentStream(name=name, stream=io.BytesIO(doc.content)))
        return markdown_sections(result.document.export_to_markdown(), doc.title)
