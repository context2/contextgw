# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Guru cards, as HTML."""

from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import HttpConnector, basic_auth, document


class GuruConnector(HttpConnector):
    """Cards of a Guru team the API token may read."""

    name = "guru"
    API = "https://api.getguru.com/api/v1"

    def __init__(self, user: str, token: str, acl: dict | None = None):
        self.acl, self.headers = acl, basic_auth(user, token)

    def list_changes(self) -> Iterator[SourceDocument]:
        cards = self.get_json(
            f"{self.API}/search/query",
            {"queryType": "cards", "maxResults": 1000, "sortField": "lastModified", "sortOrder": "DESC"},
        )
        for card in cards:
            full = self.get_json(f"{self.API}/cards/{card['id']}/extended")
            title = full.get("preferredPhrase") or card.get("preferredPhrase") or card["id"]
            yield document(
                self,
                f"guru-{card['id']}",
                title,
                f"<h1>{title}</h1>\n{full.get('content', '')}",
                "text/html",
                f"https://app.getguru.com/card/{card['id']}",
                full.get("lastModified"),
            )
