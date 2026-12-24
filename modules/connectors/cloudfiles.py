# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Shared by the connectors that read files from a storage service."""

from pathlib import Path

from contextgw.core.model import SourceDocument
from contextgw.providers.base import TYPES, document, title

READABLE = {".md", ".txt", ".html", ".htm", ".csv", ".pdf", ".docx"}  # the default extensions to index


def readable(name: str, extensions: set[str] | None = None) -> bool:
    """Whether a file's type is one the gateway can index."""
    ext = Path(name).suffix.lower()
    return ext in TYPES and (extensions is None or ext in extensions)


def file_document(
    connector,
    document_id: str,
    path: str,
    content: bytes,
    url: str,
    updated: str | None = None,
    version: str | None = None,
) -> SourceDocument:
    """A stored file as a document, typed by its extension."""
    return document(
        connector, document_id, title(path), content, TYPES[Path(path).suffix.lower()], url, updated, version
    )
