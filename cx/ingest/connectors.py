"""Connectors pull documents from source systems.

Every connector yields `SourceDocument`s with an ACL. Where the source has its own
permissions (Confluence page restrictions), they are mapped into the ACL; otherwise the
connector's `acl` option applies.
"""
from __future__ import annotations

import base64
import hashlib
import json
import re
import urllib.parse
import urllib.request
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path

import yaml

from cx.core.model import SourceDocument

PUBLIC = {"read": ["*"]}
TYPES = {".csv": "text/csv", ".md": "text/markdown", ".markdown": "text/markdown", ".txt": "text/plain",
         ".html": "text/html", ".htm": "text/html", ".pdf": "application/pdf",
         ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
         **{ext: "text/x-code" for ext in (".py", ".go", ".js", ".ts", ".java", ".rs", ".bal", ".rb", ".cs")}}
_FRONT = re.compile(rb"\A---\s*\n(.*?)\n---\s*\n", re.S)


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
        with urllib.request.urlopen(urllib.request.Request(url, headers=self.headers), timeout=30) as r:
            return r.read()

    def fetch_json(self, url: str) -> dict:
        return json.loads(self.fetch(url))


class FilesConnector:
    """Files in a folder. Markdown and text may carry YAML front-matter: title, acl, source_url, last_updated."""

    name = "files"

    def __init__(self, path: str, patterns: list[str] | None = None, acl: dict | None = None):
        self.root, self.acl = Path(path), acl
        self.patterns = patterns or ["**/*.md", "**/*.txt", "**/*.html", "**/*.csv"]

    def list_changes(self, since: str | None = None) -> Iterator[SourceDocument]:
        files = sorted({f for p in self.patterns for f in self.root.glob(p) if f.suffix.lower() in TYPES})
        for f in files:
            raw = f.read_bytes()
            body, meta = raw, {}
            if m := _FRONT.match(raw):
                meta, body = yaml.safe_load(m.group(1)) or {}, raw[m.end():]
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

    def list_changes(self, since: str | None = None) -> Iterator[SourceDocument]:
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

    def list_changes(self, since: str | None = None) -> Iterator[SourceDocument]:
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
