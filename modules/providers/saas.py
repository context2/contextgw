# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""SaaS providers: GitHub repositories and Confluence spaces. Confluence page restrictions become document ACLs."""

import base64
import json
import urllib.parse
from collections.abc import Iterator
from pathlib import Path

from cx.core.model import SourceDocument
from cx.providers.base import PUBLIC, TYPES, HttpConnector, sha256, title
from cx.providers.resilience import public_url


class GitHubConnector(HttpConnector):
    """Files from a GitHub repository (one tree call, then raw downloads)."""

    name = "github"

    def __init__(self, repo: str, path: str = "", ref: str = "main", token: str | None = None,
                 extensions: list[str] | None = None, acl: dict | None = None,
                 api: str = "https://api.github.com", raw: str = "https://raw.githubusercontent.com"):
        self.repo = repo
        self.path = path.strip("/")
        self.ref = ref
        self.acl = acl
        self.api = api
        self.raw = raw
        self.extensions = set(extensions or [".md", ".txt", ".html"])
        self.headers = {"Accept": "application/vnd.github+json"}
        if token:
            self.headers["Authorization"] = f"Bearer {token}"

    def list_changes(self) -> Iterator[SourceDocument]:
        tree = self.fetch_json(f"{self.api}/repos/{self.repo}/git/trees/{self.ref}?recursive=1")["tree"]
        for item in tree:
            p = item["path"]
            if item["type"] != "blob" or not p.startswith(self.path) or Path(p).suffix.lower() not in self.extensions:
                continue
            raw = self.fetch(f"{self.raw}/{self.repo}/{self.ref}/{urllib.parse.quote(p)}")
            yield SourceDocument(
                document_id=f"{self.repo}/{Path(p).with_suffix('').as_posix()}", title=title(p), content=raw,
                content_type=TYPES[Path(p).suffix.lower()], acl=self.acl or PUBLIC,
                metadata={"source": self.name, "source_url": f"https://github.com/{self.repo}/blob/{self.ref}/{p}",
                          "path": p},
                content_hash=item["sha"])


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

