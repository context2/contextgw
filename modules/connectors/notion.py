# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Notion pages shared with an integration, as Markdown."""

from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import HttpConnector, document
from contextgw.providers.resilience import request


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
                yield document(self, f"notion-{page['id']}", name, body, "text/markdown", page["url"],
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
