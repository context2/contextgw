# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Connectors pull documents from source systems, each with an ACL: the source's own permissions where it has them
(Confluence page restrictions), otherwise the connector's `acl` option."""

import base64
import hashlib
import json
import urllib.parse
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path

import frontmatter
import httpx
from jsonpath_ng.ext import parse as jsonpath

from cxd.core.model import SourceDocument

PUBLIC = {"read": ["*"]}
TYPES = {".csv": "text/csv", ".md": "text/markdown", ".markdown": "text/markdown", ".txt": "text/plain",
         ".html": "text/html", ".htm": "text/html", ".pdf": "application/pdf",
         ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
         **{ext: "text/x-code" for ext in (".py", ".go", ".js", ".ts", ".java", ".rs", ".bal", ".rb", ".cs")}}


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _title(name: str) -> str:
    return Path(name).stem.replace("-", " ").replace("_", " ").title()


class HttpConnector:
    """Shared JSON/bytes fetching; tests replace `fetch`."""

    headers: dict[str, str] = {}

    def fetch(self, url: str) -> bytes:
        return httpx.get(url, headers=self.headers, timeout=30, follow_redirects=True).raise_for_status().content

    def fetch_json(self, url: str) -> dict:
        return json.loads(self.fetch(url))


class FilesConnector:
    """Files in a folder. Markdown and text may carry YAML front-matter: title, acl, source_url, last_updated."""

    name = "files"

    def __init__(self, path: str, patterns: list[str] | None = None, acl: dict | None = None):
        self.root, self.acl = Path(path), acl
        self.patterns = patterns or ["**/*.md", "**/*.txt", "**/*.html", "**/*.csv"]

    def list_changes(self) -> Iterator[SourceDocument]:
        files = sorted({f for p in self.patterns for f in self.root.glob(p) if f.suffix.lower() in TYPES})
        for f in files:
            raw = f.read_bytes()
            meta, text = frontmatter.parse(raw.decode("utf-8", errors="replace"))
            body = text.encode() if meta else raw  # binary files (PDF, Office) pass through untouched
            doc_id = f.relative_to(self.root).with_suffix("").as_posix()
            yield SourceDocument(
                document_id=doc_id, title=meta.get("title", _title(f.name)), content=body,
                content_type=TYPES[f.suffix.lower()], acl=meta.get("acl", self.acl or PUBLIC),
                metadata={"source": self.name, "source_url": meta.get("source_url", f.resolve().as_uri()),
                          "last_updated": str(meta.get("last_updated", _iso(f.stat().st_mtime))),
                          "path": f.relative_to(self.root).as_posix(),
                          **{k: meta[k] for k in ("entities", "related") if k in meta}},
                content_hash=sha256(raw))


class GitHubConnector(HttpConnector):
    """Files from a GitHub repository (one tree call, then raw downloads)."""

    name = "github"

    def __init__(self, repo: str, path: str = "", ref: str = "main", token: str | None = None,
                 extensions: list[str] | None = None, acl: dict | None = None,
                 api: str = "https://api.github.com", raw: str = "https://raw.githubusercontent.com"):
        self.repo, self.path, self.ref, self.acl, self.api, self.raw = repo, path.strip("/"), ref, acl, api, raw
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
                document_id=f"{self.repo}/{Path(p).with_suffix('').as_posix()}", title=_title(p), content=raw,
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
        self.base, self.space_key, self.acl, self.page_size = base_url.rstrip("/"), space_key, acl, page_size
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
                    metadata={"source": self.name, "source_url": self.base + item["_links"]["webui"],
                              "last_updated": item["version"]["when"]},
                    content_hash=sha256(body + json.dumps(self._acl(item)).encode()))
            nxt = page.get("_links", {}).get("next")
            url = f"{self.base}{nxt}" if nxt else None

    def _acl(self, item: dict) -> dict:
        r = item.get("restrictions", {}).get("read", {}).get("restrictions", {})
        grants = [f"group:{g['name']}" for g in r.get("group", {}).get("results", [])]
        grants += [f"user:{u.get('accountId') or u.get('username')}" for u in r.get("user", {}).get("results", [])]
        return {"read": grants} if grants else (self.acl or PUBLIC)


class JsonConnector(HttpConnector):
    """Any JSON API: `items` is a JSONPath to the records, and `fields` maps id, title, content, url and updated to
    JSONPaths inside each record. Give each one in a space its own `name`, since sync tracks deletions per name."""

    def __init__(self, url: str, items: str = "$[*]", fields: dict | None = None, headers: dict | None = None,
                 acl: dict | None = None, content_type: str = "text/markdown", name: str = "json"):
        self.url, self.items, self.acl, self.content_type, self.name = url, items, acl, content_type, name
        self.fields = {"id": "id", "title": "title", "content": "content", "url": "url", "updated": "updated",
                       **(fields or {})}
        self.headers = headers or {}

    def list_changes(self) -> Iterator[SourceDocument]:
        for record in (m.value for m in jsonpath(self.items).find(self.fetch_json(self.url))):
            got = {k: next((m.value for m in jsonpath(path).find(record)), None) for k, path in self.fields.items()}
            body = str(got["content"] or "").encode()
            yield SourceDocument(
                document_id=str(got["id"]), title=str(got["title"] or got["id"]), content=body,
                content_type=self.content_type, acl=self.acl or PUBLIC,
                metadata={"source": self.name, "source_url": got["url"] or self.url,
                          **({"last_updated": str(got["updated"])} if got["updated"] else {})},
                content_hash=sha256(body + json.dumps(self.acl).encode()))
