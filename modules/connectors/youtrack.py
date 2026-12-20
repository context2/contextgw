# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""YouTrack issues, as Markdown."""

from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, HttpConnector, document


class YouTrackConnector(HttpConnector):
    """Issues of a YouTrack instance, optionally narrowed by a YouTrack query."""

    name = "youtrack"

    def __init__(self, base_url: str, token: str, query: str = "", acl: dict | None = None):
        self.base, self.query, self.acl = base_url.rstrip("/"), query, acl
        self.headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}

    def list_changes(self) -> Iterator[SourceDocument]:
        for page in range(MAX_PAGES):
            issues = self.get_json(
                f"{self.base}/api/issues",
                {
                    "fields": "idReadable,summary,description,updated",
                    "query": self.query,
                    "$top": 100,
                    "$skip": page * 100,
                },
            )
            for issue in issues:
                body = f"# {issue['idReadable']}: {issue['summary']}\n\n{issue.get('description') or ''}"
                yield document(
                    self,
                    f"youtrack-{issue['idReadable']}",
                    f"{issue['idReadable']}: {issue['summary']}",
                    body,
                    "text/markdown",
                    f"{self.base}/issue/{issue['idReadable']}",
                    str(issue.get("updated") or "") or None,
                )
            if len(issues) < 100:
                return
