# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Confluence spaces. Page read restrictions become document access lists."""

import base64
import json
import urllib.parse
from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import PUBLIC, HttpConnector, sha256
from contextgw.providers.resilience import public_url


class ConfluenceConnector(HttpConnector):
    """Pages from a Confluence space; page read restrictions become the document ACL."""

    name = "confluence"
    EXPAND = "body.storage,version,restrictions.read.restrictions.group,restrictions.read.restrictions.user"

    def __init__(self, base_url: str, space_key: str, user: str | None = None, token: str | None = None,
                 acl: dict | None = None, page_size: int = 50):
        self.base = base_url.rstrip("/")
        self.space_key = space_key
        self.acl = acl
        self.page_size = page_size
        self.headers = {}
        if user and token:
            self.headers = {"Authorization": "Basic " + base64.b64encode(f"{user}:{token}".encode()).decode()}
        elif token:
            self.headers = {"Authorization": f"Bearer {token}"}

    def list_changes(self) -> Iterator[SourceDocument]:
        query = urllib.parse.urlencode({"spaceKey": self.space_key, "type": "page", "expand": self.EXPAND,
                                        "limit": self.page_size})
        url = f"{self.base}/rest/api/content?{query}"
        while url:
            page = self.fetch_json(url)
            for item in page["results"]:
                body = item["body"]["storage"]["value"].encode()
                yield SourceDocument(
                    document_id=f"confluence-{item['id']}", title=item["title"], content=body,
                    content_type="text/html", acl=self._acl(item),
                    metadata={"source": self.name, "source_url": public_url(self.base + item["_links"]["webui"]),
                              "last_updated": item["version"]["when"]},
                    content_hash=sha256(body + json.dumps(self._acl(item)).encode()))
            nxt = page.get("_links", {}).get("next")
            url = f"{self.base}{nxt}" if nxt else None

    def _acl(self, item: dict) -> dict:
        r = item.get("restrictions", {}).get("read", {}).get("restrictions", {})
        grants = [f"group:{g['name']}" for g in r.get("group", {}).get("results", [])]
        grants += [f"user:{u.get('accountId') or u.get('username')}" for u in r.get("user", {}).get("results", [])]
        return {"read": grants} if grants else (self.acl or PUBLIC)
