# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Files provider: documents in a local folder."""

from collections.abc import Iterator
from pathlib import Path

import frontmatter

from contextgw.core.model import SourceDocument
from contextgw.providers.base import PUBLIC, TYPES, iso, sha256, title


class FilesConnector:
    """Files in a folder. Markdown and text may carry YAML front-matter: title, acl, source_url, last_updated."""

    name = "files"

    def __init__(self, path: str, patterns: list[str] | None = None, acl: dict | None = None):
        self.root = Path(path)
        self.acl = acl
        self.patterns = patterns or ["**/*.md", "**/*.txt", "**/*.html", "**/*.csv"]

    def list_changes(self) -> Iterator[SourceDocument]:
        if not self.root.is_dir():  # a missing folder is a failure, never an empty listing that deletes everything
            raise FileNotFoundError(f"no folder at {self.root}")
        files = set()
        for pattern in self.patterns:
            files |= {f for f in self.root.glob(pattern) if f.suffix.lower() in TYPES}
        for f in sorted(files):
            raw = f.read_bytes()
            meta, text = frontmatter.parse(raw.decode("utf-8", errors="replace"))
            body = text.encode() if meta else raw  # binary files (PDF, Office) pass through untouched
            relative = f.relative_to(self.root)
            metadata = {"source": self.name, "source_url": meta.get("source_url", f.resolve().as_uri()),
                        "last_updated": str(meta.get("last_updated", iso(f.stat().st_mtime))),
                        "path": relative.as_posix()}
            for key in ("entities", "related"):  # knowledge-graph hints from front-matter
                if key in meta:
                    metadata[key] = meta[key]
            yield SourceDocument(
                document_id=relative.with_suffix("").as_posix(), title=meta.get("title", title(f.name)), content=body,
                content_type=TYPES[f.suffix.lower()], acl=meta.get("acl", self.acl or PUBLIC), metadata=metadata,
                content_hash=sha256(raw))


class UploadsConnector(FilesConnector):
    """Files uploaded in the console: one folder per space, where folders are real directories. Its documents are
    filed under their own source name, so they never mix with a Folder source's, and point at `cx://` locations
    rather than paths on the server."""

    name = "upload"

    def __init__(self, path: str, space_id: str = "", acl: dict | None = None):
        super().__init__(path, ["**/*"], acl)
        self.space_id = space_id

    def list_changes(self) -> Iterator[SourceDocument]:
        for doc in super().list_changes():
            doc.metadata["source_url"] = f"cx://{self.space_id}/{doc.metadata['path']}"
            yield doc
