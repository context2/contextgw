# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Websites listed in a sitemap, from the sitemap's own host only."""

import urllib.parse
from collections.abc import Iterator
from xml.etree import ElementTree

import httpx

from contextgw.core.model import SourceDocument
from contextgw.providers.base import HttpConnector, document, title
from contextgw.providers.resilience import public_url


class SitemapConnector(HttpConnector):
    """Web pages listed in a sitemap, from the sitemap's own host only."""

    name = "sitemap"

    def __init__(self, url: str, include: str = "", max_pages: int = 500, acl: dict | None = None):
        self.url, self.include, self.max_pages, self.acl = url, include, max_pages, acl

    def _locations(self, url: str, depth: int = 0) -> Iterator[str]:
        root = ElementTree.fromstring(self.fetch(url))
        host = urllib.parse.urlsplit(self.url).netloc
        found = [e.text.strip() for e in root.iter() if e.tag.rsplit("}", 1)[-1] == "loc" and e.text]
        for location in found:
            if urllib.parse.urlsplit(location).netloc != host:
                continue
            if root.tag.rsplit("}", 1)[-1] == "sitemapindex" and depth < 2:
                yield from self._locations(location, depth + 1)
            elif self.include in location:
                yield location

    def list_changes(self) -> Iterator[SourceDocument]:
        pages = list(dict.fromkeys(self._locations(self.url)))
        if len(pages) > self.max_pages:
            raise ValueError(f"the sitemap lists {len(pages)} pages, over max_pages={self.max_pages}")
        for page in pages:
            name = title(urllib.parse.urlsplit(page).path.rstrip("/").rsplit("/", 1)[-1] or "home")
            try:
                body = self.fetch(page).decode(errors="replace")
            except httpx.HTTPStatusError as e:
                if e.response.status_code in (404, 410):  # a listed page that is gone is simply not indexed
                    continue
                raise
            yield document(self, public_url(page), name, body, "text/html", page)
