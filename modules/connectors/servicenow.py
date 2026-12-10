# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""ServiceNow Knowledge articles. Read criteria become access lists through a mapping you give; an article whose
criteria are not mapped, or that has "cannot read" criteria, is skipped."""

import logging
import urllib.parse
from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import HttpConnector, basic_auth, document, mapped_grants, source_acl

log = logging.getLogger("contextgw")


def _split(value: str | None) -> list[str]:
    return [v for v in (value or "").split(",") if v]


def _utc(value: str | None) -> str | None:
    """ServiceNow's internal UTC timestamp ("2026-10-02 09:14:00") as ISO 8601."""
    return value.replace(" ", "T") + "Z" if value else None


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
                        **(basic_auth(user, password) if user else {"Authorization": f"Bearer {token}"})}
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
            grants += mapped_grants(self.criteria, criterion) or mapped_grants(self.criteria, self._name(criterion))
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
            yield document(self, f"servicenow-{article['number']}", name, html, "text/html",
                           f"{self.base}/kb_view.do?sysparm_article={article['number']}", acl=acl,
                           updated=_utc(article.get("sys_updated_on")), version=article.get("sys_updated_on"))
