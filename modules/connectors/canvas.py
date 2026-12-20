# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Canvas LMS course pages, as HTML."""

from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, HttpConnector, document


class CanvasConnector(HttpConnector):
    """Wiki pages of the Canvas courses an access token may read, all of them or only the listed course ids."""

    name = "canvas"

    def __init__(self, base_url: str, token: str, courses: list[str] | None = None, acl: dict | None = None):
        self.base, self.courses, self.acl = base_url.rstrip("/"), [str(c) for c in courses or []], acl
        self.headers = {"Authorization": f"Bearer {token}"}

    def _list(self, path: str) -> Iterator[dict]:
        for page in range(1, MAX_PAGES):
            found = self.get_json(f"{self.base}/api/v1/{path}", {"per_page": 100, "page": page})
            yield from found
            if len(found) < 100:
                return

    def list_changes(self) -> Iterator[SourceDocument]:
        courses = self.courses or [str(c["id"]) for c in self._list("courses")]
        for course in courses:
            for item in self._list(f"courses/{course}/pages"):
                page = self.get_json(f"{self.base}/api/v1/courses/{course}/pages/{item['url']}")
                if not page.get("body") or not page.get("published", True):
                    continue
                yield document(
                    self,
                    f"canvas-{course}-{page['page_id']}",
                    page["title"],
                    f"<h1>{page['title']}</h1>\n{page['body']}",
                    "text/html",
                    page.get("html_url", f"{self.base}/courses/{course}/pages/{item['url']}"),
                    page.get("updated_at"),
                )
