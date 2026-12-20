# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Productboard features and notes, as Markdown."""

from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, HttpConnector, document


class ProductboardConnector(HttpConnector):
    """Features of a Productboard workspace."""

    name = "productboard"
    API = "https://api.productboard.com"

    def __init__(self, token: str, acl: dict | None = None):
        self.acl = acl
        self.headers = {"Authorization": f"Bearer {token}", "X-Version": "1"}

    def list_changes(self) -> Iterator[SourceDocument]:
        url = f"{self.API}/features"
        for _ in range(MAX_PAGES):
            page = self.get_json(url)
            for feature in page.get("data", []):
                body = f"# {feature['name']}\n\n{feature.get('description') or ''}"
                yield document(
                    self,
                    f"productboard-{feature['id']}",
                    feature["name"],
                    body,
                    "text/html",
                    (feature.get("links") or {}).get("html", ""),
                    feature.get("updatedAt"),
                )
            url = page.get("links", {}).get("next")
            if not url:
                return
