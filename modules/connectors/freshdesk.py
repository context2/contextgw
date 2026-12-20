# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Freshdesk solution articles and tickets."""

from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, HttpConnector, basic_auth, document


class FreshdeskConnector(HttpConnector):
    """Published knowledge base articles of a Freshdesk account, and its tickets when asked."""

    name = "freshdesk"

    def __init__(self, domain: str, api_key: str, tickets: bool = False, acl: dict | None = None):
        self.base = f"https://{domain}.freshdesk.com/api/v2" if "." not in domain else f"https://{domain}/api/v2"
        self.tickets, self.acl = tickets, acl
        self.headers = basic_auth(api_key, "X")

    def _pages(self, path: str, params: dict | None = None) -> Iterator[dict]:
        for page in range(1, MAX_PAGES):
            found = self.get_json(f"{self.base}/{path}", {**(params or {}), "page": page, "per_page": 100})
            yield from found
            if len(found) < 100:
                return

    def list_changes(self) -> Iterator[SourceDocument]:
        for category in self.get_json(f"{self.base}/solutions/categories"):
            for folder in self.get_json(f"{self.base}/solutions/categories/{category['id']}/folders"):
                for article in self._pages(f"solutions/folders/{folder['id']}/articles"):
                    if article.get("status") != 2:  # 2 is published
                        continue
                    yield document(
                        self,
                        f"freshdesk-article-{article['id']}",
                        article["title"],
                        f"<h1>{article['title']}</h1>\n{article.get('description') or ''}",
                        "text/html",
                        f"{self.base.split('/api/')[0]}/support/solutions/articles/{article['id']}",
                        article.get("updated_at"),
                    )
        if self.tickets:
            for ticket in self._pages("tickets"):
                body = f"# #{ticket['id']}: {ticket['subject']}\n\n{ticket.get('description_text') or ''}"
                yield document(
                    self,
                    f"freshdesk-ticket-{ticket['id']}",
                    ticket["subject"],
                    body,
                    "text/markdown",
                    f"{self.base.split('/api/')[0]}/a/tickets/{ticket['id']}",
                    ticket.get("updated_at"),
                )
