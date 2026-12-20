# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Discourse topics, as HTML."""

from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, HttpConnector, document


class DiscourseConnector(HttpConnector):
    """Every topic the API key may read in a Discourse forum, with its posts."""

    name = "discourse"

    def __init__(self, base_url: str, api_key: str, api_username: str = "system", acl: dict | None = None):
        self.base, self.acl = base_url.rstrip("/"), acl
        self.headers = {"Api-Key": api_key, "Api-Username": api_username}

    def _posts(self, topic: dict) -> list[dict]:
        posts = list(topic["post_stream"]["posts"])
        have = {p["id"] for p in posts}
        rest = [i for i in topic["post_stream"].get("stream", []) if i not in have]
        for start in range(0, len(rest), 20):
            ids = "&".join(f"post_ids[]={i}" for i in rest[start : start + 20])
            found = self.get_json(f"{self.base}/t/{topic['id']}/posts.json?{ids}")
            posts += found["post_stream"]["posts"]
        return posts

    def list_changes(self) -> Iterator[SourceDocument]:
        for page in range(MAX_PAGES):
            listing = self.get_json(f"{self.base}/latest.json", {"page": page})
            topics = listing.get("topic_list", {}).get("topics", [])
            for item in topics:
                topic = self.get_json(f"{self.base}/t/{item['id']}.json")
                body = "".join(
                    f"<h2>{p.get('name') or p['username']}</h2>\n{p['cooked']}\n" for p in self._posts(topic)
                )
                yield document(
                    self,
                    f"discourse-{item['id']}",
                    item["title"],
                    f"<h1>{item['title']}</h1>\n{body}",
                    "text/html",
                    f"{self.base}/t/{item['slug']}/{item['id']}",
                    item.get("last_posted_at"),
                )
            if not topics:
                return
