# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""XenForo forum threads, as HTML."""

from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, HttpConnector, document


class XenForoConnector(HttpConnector):
    """Threads a XenForo API key may read, with their posts."""

    name = "xenforo"

    def __init__(self, base_url: str, api_key: str, api_user: int | None = None, acl: dict | None = None):
        self.base, self.acl = base_url.rstrip("/"), acl
        self.headers = {"XF-Api-Key": api_key, **({"XF-Api-User": str(api_user)} if api_user else {})}

    def list_changes(self) -> Iterator[SourceDocument]:
        for page in range(1, MAX_PAGES):
            listing = self.get_json(f"{self.base}/api/threads", {"page": page})
            for thread in listing.get("threads", []):
                posts = []
                for post_page in range(1, MAX_PAGES):
                    found = self.get_json(f"{self.base}/api/threads/{thread['thread_id']}/posts", {"page": post_page})
                    posts += found.get("posts", [])
                    if post_page >= (found.get("pagination") or {}).get("last_page", 1):
                        break
                body = "".join(f"<h2>{p.get('username', '')}</h2>\n<p>{p.get('message', '')}</p>\n" for p in posts)
                yield document(
                    self,
                    f"xenforo-{thread['thread_id']}",
                    thread["title"],
                    f"<h1>{thread['title']}</h1>\n{body}",
                    "text/html",
                    thread.get("view_url", ""),
                    str(thread.get("last_post_date") or "") or None,
                )
            if page >= (listing.get("pagination") or {}).get("last_page", 1):
                return
