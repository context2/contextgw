# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""A website, crawled from a start page along its own links."""

import re
import urllib.parse
from collections import deque
from collections.abc import Iterator

import httpx

from contextgw.core.model import SourceDocument
from contextgw.providers.base import HttpConnector, document, title
from contextgw.providers.resilience import public_url

LINK = re.compile(r'<a\s[^>]*href=["\']([^"\'#]+)', re.IGNORECASE)


class WebConnector(HttpConnector):
    """Pages reached by following links from a start page, on that site's own host and under its path only."""

    name = "web"

    def __init__(self, url: str, max_pages: int = 200, include: str = "", acl: dict | None = None):
        parts = urllib.parse.urlsplit(url)
        self.url, self.host, self.prefix = url, parts.netloc, parts.path.rsplit("/", 1)[0] + "/"
        self.max_pages, self.include, self.acl = max_pages, include, acl

    def _inside(self, link: str) -> bool:
        parts = urllib.parse.urlsplit(link)
        return (
            parts.scheme in ("http", "https")
            and parts.netloc == self.host
            and parts.path.startswith(self.prefix)
            and self.include in link
            and not parts.path.lower().endswith((".png", ".jpg", ".gif", ".css", ".js", ".zip", ".pdf"))
        )

    def list_changes(self) -> Iterator[SourceDocument]:
        queue, seen = deque([self.url]), {self.url}
        while queue and len(seen) <= self.max_pages:
            page = queue.popleft()
            try:
                html = self.fetch(page).decode(errors="replace")
            except httpx.HTTPStatusError as e:
                if e.response.status_code in (404, 410):
                    continue
                raise
            for href in LINK.findall(html):
                link = urllib.parse.urljoin(page, href).split("#")[0]
                if link not in seen and self._inside(link):
                    seen.add(link)
                    queue.append(link)
            name = title(urllib.parse.urlsplit(page).path.rstrip("/").rsplit("/", 1)[-1] or "home")
            yield document(self, public_url(page), name, html, "text/html", page)
