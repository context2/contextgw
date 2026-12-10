# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Zendesk Help Center articles. User segments become access lists through a mapping you give; an article whose
segments are not mapped is skipped."""

import logging
from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import HttpConnector, basic_auth, document, mapped_grants, source_acl

log = logging.getLogger("contextgw")


class ZendeskConnector(HttpConnector):
    """Published Help Center articles. Articles visible to everyone get the space's readers; articles limited to user
    segments get the grants that `segments` maps those segments to, by id or name."""

    name = "zendesk"

    def __init__(self, base_url: str, email: str, token: str, segments: dict | None = None,
                 locale: str | None = None):
        self.base = base_url.rstrip("/")
        self.segments = {str(k): v for k, v in (segments or {}).items()}
        self.locale = locale
        self.headers = basic_auth(f"{email}/token", token)
        self._known: dict[int, dict] = {}

    def _segment(self, segment_id: int) -> dict:
        if segment_id not in self._known:
            url = f"{self.base}/api/v2/help_center/user_segments/{segment_id}.json"
            self._known[segment_id] = self.fetch_json(url)["user_segment"]
        return self._known[segment_id]

    def _acl(self, article: dict) -> dict | None:
        ids = [i for i in (article.get("user_segment_ids") or [article.get("user_segment_id")]) if i is not None]
        if not ids:
            return source_acl([], everyone=True)
        grants = []
        for segment_id in ids:  # an article is visible to any of its segments
            grants += mapped_grants(self.segments, segment_id, self._segment(segment_id).get("name"))
        return source_acl(grants)

    def list_changes(self) -> Iterator[SourceDocument]:
        locale = f"/{self.locale}" if self.locale else ""
        url = f"{self.base}/api/v2/help_center{locale}/articles.json?page%5Bsize%5D=100"
        while url:
            page = self.fetch_json(url)
            for article in page.get("articles", []):
                if article.get("draft"):
                    continue
                acl = self._acl(article)
                if acl is None:
                    log.warning("zendesk: skipped article %s, its user segments are not mapped", article["id"])
                    continue
                html = f"<h1>{article['title']}</h1>\n{article.get('body') or ''}"
                yield document(self, f"zendesk-{article['id']}", article["title"], html, "text/html",
                               article.get("html_url", ""), acl=acl, updated=article.get("updated_at"),
                               version=article.get("updated_at"))
            url = page.get("links", {}).get("next") if page.get("meta", {}).get("has_more") else None
