# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Outline documents, as Markdown."""

from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, HttpConnector, document


class OutlineConnector(HttpConnector):
    """Every document the API token may read in an Outline workspace."""

    name = "outline"

    def __init__(self, token: str, base_url: str = "https://app.getoutline.com", acl: dict | None = None):
        self.base, self.acl = base_url.rstrip("/"), acl
        self.headers = {"Authorization": f"Bearer {token}"}

    def list_changes(self) -> Iterator[SourceDocument]:
        for page in range(MAX_PAGES):
            found = self.send_json("POST", f"{self.base}/api/documents.list", {"limit": 100, "offset": page * 100})
            for doc in found.get("data", []):
                yield document(
                    self,
                    f"outline-{doc['id']}",
                    doc["title"],
                    f"# {doc['title']}\n\n{doc.get('text', '')}",
                    "text/markdown",
                    f"{self.base}{doc.get('url', '')}",
                    doc.get("updatedAt"),
                )
            if len(found.get("data", [])) < 100:
                return
