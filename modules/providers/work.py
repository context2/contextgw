# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Work tool and web providers: GitLab, Jira Cloud, Notion, Slack and websites listed in a sitemap. Each reads every
page of results or fails, because sync deletes whatever a successful listing no longer contains."""

import base64
import json
import time
import urllib.parse
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from xml.etree import ElementTree

import httpx

from cx.core.model import SourceDocument
from cx.providers.base import PUBLIC, TYPES, HttpConnector, iso, sha256, title
from cx.providers.resilience import public_url, request


def _document(connector, document_id: str, name: str, body: str, content_type: str, url: str,
              updated: str | None = None, version: str | None = None) -> SourceDocument:
    acl = connector.acl or PUBLIC  # readers of the space; the source's own permissions are not copied
    content = body.encode()
    return SourceDocument(
        document_id=document_id, title=name, content=content, content_type=content_type, acl=acl,
        metadata={"source": connector.name, "source_url": public_url(url),
                  **({"last_updated": updated} if updated else {})},
        content_hash=sha256((version.encode() if version else content) + json.dumps(acl).encode()))


class GitLabConnector(HttpConnector):
    """Files from a GitLab project, on gitlab.com or your own server."""

    name = "gitlab"

    def __init__(self, project: str, path: str = "", ref: str = "main", token: str | None = None,
                 extensions: list[str] | None = None, acl: dict | None = None, base_url: str = "https://gitlab.com"):
        self.project, self.path, self.ref, self.acl = project, path.strip("/"), ref, acl
        self.base = base_url.rstrip("/")
        self.extensions = set(extensions or [".md", ".txt", ".html"])
        self.headers = {"Authorization": f"Bearer {token}"} if token else {}

    def list_changes(self) -> Iterator[SourceDocument]:
        repo = f"{self.base}/api/v4/projects/{urllib.parse.quote(self.project, safe='')}/repository"
        page, items = 1, []
        while True:
            query = urllib.parse.urlencode({"recursive": "true", "per_page": 100, "ref": self.ref, "page": page})
            batch = self.fetch_json(f"{repo}/tree?{query}")
            items += batch
            if len(batch) < 100:
                break
            page += 1
        for item in items:
            p = item["path"]
            if item["type"] != "blob" or not p.startswith(self.path) or Path(p).suffix.lower() not in self.extensions:
                continue
            raw = self.fetch(f"{repo}/files/{urllib.parse.quote(p, safe='')}/raw?ref={urllib.parse.quote(self.ref)}")
            yield _document(self, f"{self.project}/{Path(p).with_suffix('').as_posix()}", title(p), raw.decode(
                errors="replace"), TYPES.get(Path(p).suffix.lower(), "text/plain"),
                f"{self.base}/{self.project}/-/blob/{self.ref}/{p}", version=item["id"])


class JiraConnector(HttpConnector):
    """Issues of a Jira Cloud project. Issues with a security level are skipped, since that level is not copied."""

    name = "jira"

    def __init__(self, base_url: str, project: str, user: str, token: str | None = None, acl: dict | None = None):
        self.base, self.project, self.acl = base_url.rstrip("/"), project, acl
        self.headers = {"Authorization": "Basic " + base64.b64encode(f"{user}:{token}".encode()).decode()}

    def list_changes(self) -> Iterator[SourceDocument]:
        query = {"jql": f'project = "{self.project}" ORDER BY key', "maxResults": 100,
                 "fields": "summary,description,updated,status,security"}
        while True:
            page = self.fetch_json(f"{self.base}/rest/api/2/search/jql?{urllib.parse.urlencode(query)}")
            for issue in page["issues"]:
                fields = issue["fields"]
                if fields.get("security"):
                    continue
                status = (fields.get("status") or {}).get("name", "")
                body = f"# {issue['key']}: {fields['summary']}\n\nStatus: {status}\n\n{fields.get('description') or ''}"
                yield _document(self, f"jira-{issue['key']}", f"{issue['key']}: {fields['summary']}", body,
                                "text/markdown", f"{self.base}/browse/{issue['key']}", fields.get("updated"))
            if not page.get("nextPageToken"):
                return
            query["nextPageToken"] = page["nextPageToken"]


class NotionConnector(HttpConnector):
    """Every page shared with a Notion integration, as Markdown."""

    name = "notion"
    API = "https://api.notion.com/v1"
    PREFIX = {"heading_1": "# ", "heading_2": "## ", "heading_3": "### ", "bulleted_list_item": "- ",
              "numbered_list_item": "1. ", "quote": "> "}

    def __init__(self, token: str | None = None, acl: dict | None = None):
        self.acl = acl
        self.headers = {"Authorization": f"Bearer {token}", "Notion-Version": "2022-06-28"}

    def post_json(self, url: str, body: dict) -> dict:
        return request("POST", url, json=body, headers=self.headers, timeout=self.timeout,
                       attempts=self.attempts).json()

    def list_changes(self) -> Iterator[SourceDocument]:
        query = {"filter": {"property": "object", "value": "page"}, "page_size": 100}
        while True:
            found = self.post_json(f"{self.API}/search", query)
            for page in found["results"]:
                name = next(("".join(t["plain_text"] for t in p["title"]) for p in page["properties"].values()
                             if p["type"] == "title"), "") or "Untitled"
                body = f"# {name}\n\n" + "\n\n".join(self._blocks(page["id"]))
                yield _document(self, f"notion-{page['id']}", name, body, "text/markdown", page["url"],
                                page.get("last_edited_time"))
            if not found.get("has_more"):
                return
            query["start_cursor"] = found["next_cursor"]

    def _blocks(self, block_id: str, depth: int = 0) -> Iterator[str]:
        url = f"{self.API}/blocks/{block_id}/children?page_size=100"
        cursor = ""
        while True:
            found = self.fetch_json(url + cursor)
            for block in found["results"]:
                kind = block["type"]
                text = "".join(t["plain_text"] for t in block.get(kind, {}).get("rich_text", []))
                if text:
                    yield self.PREFIX.get(kind, "") + text
                if block.get("has_children") and kind not in ("child_page", "child_database") and depth < 5:
                    yield from self._blocks(block["id"], depth + 1)
            if not found.get("has_more"):
                return
            cursor = f"&start_cursor={found['next_cursor']}"


class SlackConnector(HttpConnector):
    """Messages of public Slack channels, one document per channel and day, for the last `days` days."""

    name = "slack"
    API = "https://slack.com/api"

    def __init__(self, channels: list[str], token: str | None = None, days: int = 90, acl: dict | None = None):
        self.channels, self.days, self.acl = channels, days, acl
        self.headers = {"Authorization": f"Bearer {token}"}

    def _call(self, method: str, **params) -> dict:
        found = self.fetch_json(f"{self.API}/{method}?{urllib.parse.urlencode(params)}")
        if not found.get("ok"):
            raise ValueError(f"Slack {method} failed: {found.get('error')}")
        return found

    def _pages(self, method: str, **params) -> Iterator[dict]:
        while True:
            found = self._call(method, limit=200, **params)
            yield from found["messages"]
            params["cursor"] = found.get("response_metadata", {}).get("next_cursor")
            if not params["cursor"]:
                return

    def list_changes(self) -> Iterator[SourceDocument]:
        oldest = int(time.time()) - self.days * 86400
        for channel in self.channels:
            info = self._call("conversations.info", channel=channel)["channel"]
            if info.get("is_private") or info.get("is_im") or info.get("is_mpim"):
                raise ValueError(f"Slack channel {channel} is not public; only public channels are read")
            days: dict[str, list[tuple[float, str]]] = {}
            for message in self._pages("conversations.history", channel=channel, oldest=oldest):
                thread = ([message] if not message.get("reply_count")
                          else self._pages("conversations.replies", channel=channel, ts=message["ts"]))
                day = datetime.fromtimestamp(float(message["ts"]), UTC).strftime("%Y-%m-%d")
                days.setdefault(day, []).extend((float(m["ts"]), m.get("text", "")) for m in thread if m.get("text"))
            for day, messages in sorted(days.items()):
                body = f"# #{info['name']} on {day}\n\n" + "\n\n".join(text for _, text in sorted(messages))
                yield _document(self, f"slack-{channel}-{day}", f"#{info['name']} {day}", body, "text/markdown",
                                f"https://slack.com/app_redirect?channel={channel}", iso(max(messages)[0]))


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
            yield _document(self, public_url(page), name, body, "text/html", page)
