# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""BookStack pages, as HTML."""

from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, HttpConnector, document


class BookStackConnector(HttpConnector):
    """Every page the API token may read in a BookStack instance."""

    name = "bookstack"

    def __init__(self, base_url: str, token_id: str, token_secret: str, acl: dict | None = None):
        self.base, self.acl = base_url.rstrip("/"), acl
        self.headers = {"Authorization": f"Token {token_id}:{token_secret}"}

    def list_changes(self) -> Iterator[SourceDocument]:
        for page in range(MAX_PAGES):
            listing = self.get_json(f"{self.base}/api/pages", {"count": 100, "offset": page * 100})
            for item in listing.get("data", []):
                full = self.get_json(f"{self.base}/api/pages/{item['id']}")
                url = (
                    f"{self.base}/books/{full.get('book_slug') or full['book_id']}/page/{full.get('slug', item['id'])}"
                )
                yield document(
                    self,
                    f"bookstack-{item['id']}",
                    full["name"],
                    f"<h1>{full['name']}</h1>\n{full.get('html', '')}",
                    "text/html",
                    url,
                    full.get("updated_at"),
                )
            if len(listing.get("data", [])) < 100:
                return
