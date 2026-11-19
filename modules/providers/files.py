# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Files provider: documents in a local folder."""

from collections.abc import Iterator
from pathlib import Path

import frontmatter

from cx.core.model import SourceDocument
from cx.providers.base import PUBLIC, TYPES, iso, sha256, title


class FilesConnector:
    """Files in a folder. Markdown and text may carry YAML front-matter: title, acl, source_url, last_updated."""

    name = "files"

    def __init__(self, path: str, patterns: list[str] | None = None, acl: dict | None = None):
        self.root, self.acl = Path(path), acl
        self.patterns = patterns or ["**/*.md", "**/*.txt", "**/*.html", "**/*.csv"]

    def list_changes(self) -> Iterator[SourceDocument]:
        files = sorted({f for p in self.patterns for f in self.root.glob(p) if f.suffix.lower() in TYPES})
        for f in files:
            raw = f.read_bytes()
            meta, text = frontmatter.parse(raw.decode("utf-8", errors="replace"))
            body = text.encode() if meta else raw  # binary files (PDF, Office) pass through untouched
            doc_id = f.relative_to(self.root).with_suffix("").as_posix()
            yield SourceDocument(
                document_id=doc_id, title=meta.get("title", title(f.name)), content=body,
                content_type=TYPES[f.suffix.lower()], acl=meta.get("acl", self.acl or PUBLIC),
                metadata={"source": self.name, "source_url": meta.get("source_url", f.resolve().as_uri()),
                          "last_updated": str(meta.get("last_updated", iso(f.stat().st_mtime))),
                          "path": f.relative_to(self.root).as_posix(),
                          **{k: meta[k] for k in ("entities", "related") if k in meta}},
                content_hash=sha256(raw))
