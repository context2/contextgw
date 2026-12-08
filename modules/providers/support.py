# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Support knowledge: Zendesk Help Center articles and ServiceNow Knowledge articles. Who may read an article in the
source becomes its access list through a mapping you give; an article whose audience cannot be mapped is skipped."""

import base64
import json
import logging
import urllib.parse
from collections.abc import Iterator

from cx.core.model import SourceDocument
from cx.providers.base import HttpConnector, sha256, source_acl
from cx.providers.resilience import public_url

log = logging.getLogger("cx")


def _basic(user: str, secret: str) -> dict:
    return {"Authorization": "Basic " + base64.b64encode(f"{user}:{secret}".encode()).decode()}


def _grants(mapping: dict, *keys) -> list[str]:
    for key in keys:
        if key is not None and str(key) in mapping:
            found = mapping[str(key)]
            return [found] if isinstance(found, str) else list(found)
    return []


def _split(value: str | None) -> list[str]:
    return [v for v in (value or "").split(",") if v]


def _utc(value: str | None) -> str | None:
    """ServiceNow's internal UTC timestamp ("2026-10-02 09:14:00") as ISO 8601."""
    return value.replace(" ", "T") + "Z" if value else None


def _document(connector, document_id: str, name: str, html: str, url: str, acl: dict, updated: str | None,
              version: str) -> SourceDocument:
    return SourceDocument(
        document_id=document_id, title=name, content=html.encode(), content_type="text/html", acl=acl,
        metadata={"source": connector.name, "source_url": public_url(url),
                  **({"last_updated": updated} if updated else {})},
        content_hash=sha256(f"{version}:{json.dumps(acl, sort_keys=True)}".encode()))


class ZendeskConnector(HttpConnector):
    """Published Help Center articles. Articles visible to everyone get the space's readers; articles limited to user
    segments get the grants that `segments` maps those segments to, by id or name."""

    name = "zendesk"

    def __init__(self, base_url: str, email: str, token: str, segments: dict | None = None,
                 locale: str | None = None):
        self.base = base_url.rstrip("/")
        self.segments = {str(k): v for k, v in (segments or {}).items()}
        self.locale = locale
        self.headers = _basic(f"{email}/token", token)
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
            grants += _grants(self.segments, segment_id, self._segment(segment_id).get("name"))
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
                yield _document(self, f"zendesk-{article['id']}", article["title"], html, article.get("html_url", ""),
                                acl, article.get("updated_at"), article.get("updated_at") or sha256(html.encode()))
            url = page.get("links", {}).get("next") if page.get("meta", {}).get("has_more") else None


class ServiceNowConnector(HttpConnector):
    """Published Knowledge articles, from every knowledge base or one. Read criteria (the article's own, else its
    knowledge base's) become grants through `criteria`, by user criteria sys_id or name. Articles with no criteria get
    the space's readers; articles with any "cannot read" criteria are skipped, because a denial cannot be expressed."""

    name = "servicenow"
    FIELDS = ("sys_id,number,short_description,text,sys_updated_on,kb_knowledge_base,"
              "can_read_user_criteria,cannot_read_user_criteria")

    def __init__(self, base_url: str, user: str | None = None, password: str | None = None,
                 token: str | None = None, knowledge_base: str | None = None, criteria: dict | None = None,
                 page_size: int = 100):
        self.base = base_url.rstrip("/")
        self.knowledge_base = knowledge_base
        self.criteria = {str(k): v for k, v in (criteria or {}).items()}
        self.page_size = page_size
        self.headers = {"Accept": "application/json",
                        **(_basic(user, password) if user else {"Authorization": f"Bearer {token}"})}
        self._bases: dict[str, tuple[list[str], list[str]]] = {}
        self._names: dict[str, str] = {}

    def _table(self, table: str, query: str, fields: str) -> Iterator[dict]:
        offset = 0
        while True:
            params = {"sysparm_query": query, "sysparm_fields": fields, "sysparm_exclude_reference_link": "true",
                      "sysparm_limit": self.page_size, "sysparm_offset": offset}
            rows = self.fetch_json(f"{self.base}/api/now/table/{table}?{urllib.parse.urlencode(params)}")["result"]
            yield from rows
            if len(rows) < self.page_size:
                return
            offset += self.page_size

    def _base_criteria(self, kb: str) -> tuple[list[str], list[str]]:
        if kb not in self._bases:
            can = [r["user_criteria"] for r in self._table("kb_uc_can_read_mtom", f"kb_knowledge_base={kb}",
                                                           "user_criteria")]
            cannot = [r["user_criteria"] for r in self._table("kb_uc_cannot_read_mtom", f"kb_knowledge_base={kb}",
                                                              "user_criteria")]
            self._bases[kb] = (can, cannot)
        return self._bases[kb]

    def _name(self, criterion: str) -> str | None:
        if criterion not in self._names:
            found = self.fetch_json(f"{self.base}/api/now/table/user_criteria/{criterion}?sysparm_fields=name")
            self._names[criterion] = (found.get("result") or {}).get("name", "")
        return self._names[criterion] or None

    def _acl(self, article: dict) -> dict | None:
        can_base, cannot_base = self._base_criteria(article.get("kb_knowledge_base", ""))
        if _split(article.get("cannot_read_user_criteria")) or cannot_base:
            return None
        can = _split(article.get("can_read_user_criteria")) or can_base
        if not can:
            return source_acl([], everyone=True)
        grants = []
        for criterion in can:
            grants += _grants(self.criteria, criterion) or _grants(self.criteria, self._name(criterion))
        return source_acl(grants)

    def list_changes(self) -> Iterator[SourceDocument]:
        query = "workflow_state=published"
        if self.knowledge_base:
            query += f"^kb_knowledge_base={self.knowledge_base}"
        for article in self._table("kb_knowledge", query + "^ORDERBYnumber", self.FIELDS):
            acl = self._acl(article)
            if acl is None:
                log.warning("servicenow: skipped %s, its read criteria cannot be mapped", article["number"])
                continue
            name = article.get("short_description") or article["number"]
            html = f"<h1>{name}</h1>\n{article.get('text') or ''}"
            yield _document(self, f"servicenow-{article['number']}", name, html,
                            f"{self.base}/kb_view.do?sysparm_article={article['number']}", acl,
                            _utc(article.get("sys_updated_on")), article.get("sys_updated_on") or sha256(html.encode()))
