# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""SaaS providers: GitHub repositories, issues and discussions, and Confluence spaces. Confluence page restrictions
become document ACLs."""

import base64
import json
import time
import urllib.parse
from collections.abc import Iterator
from pathlib import Path

from cx.core.model import SourceDocument
from cx.providers.base import PUBLIC, TYPES, HttpConnector, iso, sha256, title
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


class GitHubIssuesConnector(HttpConnector):
    """Issues, pull requests and discussions of a GitHub repository, each with its comments, updated in the last
    `days` days (0 for all). A public repository's items get the space's readers; a private repository needs `acl`."""

    name = "github-issues"
    DISCUSSIONS = """query($owner: String!, $name: String!, $after: String) {
      repository(owner: $owner, name: $name) {
        discussions(first: 50, after: $after, orderBy: {field: UPDATED_AT, direction: DESC}) {
          pageInfo { hasNextPage endCursor }
          nodes { number title body url updatedAt category { name }
                  comments(first: 50) { nodes { body author { login } } } }
        }
      }
    }"""

    def __init__(self, repo: str, token: str | None = None, include: list[str] | None = None, days: int = 365,
                 comments: bool = True, acl: dict | None = None, api: str = "https://api.github.com"):
        self.repo, self.acl, self.api, self.days, self.comments = repo, acl, api.rstrip("/"), days, comments
        self.include = set(include or ["issues", "pulls"])
        unknown = self.include - {"issues", "pulls", "discussions"}
        if unknown:
            raise ValueError(f"github-issues: unknown include {sorted(unknown)}")
        if "discussions" in self.include and not token:
            raise ValueError("github-issues: discussions need a token")
        self.headers = {"Accept": "application/vnd.github+json"}
        if token:
            self.headers["Authorization"] = f"Bearer {token}"

    def _since(self) -> str | None:
        return iso(time.time() - self.days * 86400) if self.days else None

    def _comments(self, number: int) -> list[str]:
        found, page = [], 1
        while True:
            batch = self.fetch_json(f"{self.api}/repos/{self.repo}/issues/{number}/comments?per_page=100&page={page}")
            found += [f"**{c['user']['login']}** wrote\n\n{c.get('body') or ''}" for c in batch]
            if len(batch) < 100:
                return found
            page += 1

    def _document(self, kind: str, number: int, name: str, body: str, url: str, updated: str, acl: dict):
        return SourceDocument(
            document_id=f"{self.repo}/{kind}/{number}", title=f"#{number} {name}", content=body.encode(),
            content_type="text/markdown", acl=acl,
            metadata={"source": self.name, "source_url": url, "last_updated": updated},
            content_hash=sha256(f"{updated}:{json.dumps(acl, sort_keys=True)}".encode()))

    def _issues(self, acl: dict) -> Iterator[SourceDocument]:
        params = {"state": "all", "per_page": 100, "sort": "updated", "direction": "desc"}
        if since := self._since():
            params["since"] = since
        page = 1
        while True:
            batch = self.fetch_json(f"{self.api}/repos/{self.repo}/issues?{urllib.parse.urlencode(params)}&page={page}")
            for item in batch:
                pull = "pull_request" in item
                if ("pulls" if pull else "issues") not in self.include:
                    continue
                labels = ", ".join(label["name"] for label in item.get("labels", []))
                state = "merged" if pull and (item["pull_request"] or {}).get("merged_at") else item["state"]
                parts = [f"# {item['title']}", f"{'Pull request' if pull else 'Issue'} #{item['number']} is {state}"
                         + (f", labelled {labels}." if labels else "."), item.get("body") or ""]
                if self.comments and item.get("comments"):
                    parts += ["## Comments", *self._comments(item["number"])]
                yield self._document("pull" if pull else "issues", item["number"], item["title"], "\n\n".join(parts),
                                     item["html_url"], item["updated_at"], acl)
            if len(batch) < 100:
                return
            page += 1

    def _discussions(self, acl: dict) -> Iterator[SourceDocument]:
        owner, name = self.repo.split("/", 1)
        since, after = self._since(), None
        while True:
            found = self.post(f"{self.api}/graphql", json={"query": self.DISCUSSIONS, "variables": {
                "owner": owner, "name": name, "after": after}}).json()
            if found.get("errors"):
                raise ValueError(f"github-issues: GraphQL error {found['errors'][0].get('message')}")
            discussions = found["data"]["repository"]["discussions"]
            for d in discussions["nodes"]:
                if since and d["updatedAt"] < since:
                    return
                replies = [f"**{(c.get('author') or {}).get('login', 'ghost')}** wrote\n\n{c['body']}"
                           for c in d["comments"]["nodes"]]
                body = "\n\n".join([f"# {d['title']}", f"Discussion #{d['number']} in {d['category']['name']}.",
                                     d.get("body") or "", *(["## Comments", *replies] if replies else [])])
                yield self._document("discussions", d["number"], d["title"], body, d["url"], d["updatedAt"], acl)
            if not discussions["pageInfo"]["hasNextPage"]:
                return
            after = discussions["pageInfo"]["endCursor"]

    def list_changes(self) -> Iterator[SourceDocument]:
        private = self.fetch_json(f"{self.api}/repos/{self.repo}").get("private", True)
        if private and not self.acl:
            raise ValueError(f"github-issues: {self.repo} is private; set acl to the people who may read it")
        acl = self.acl or PUBLIC
        if self.include & {"issues", "pulls"}:
            yield from self._issues(acl)
        if "discussions" in self.include:
            yield from self._discussions(acl)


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

