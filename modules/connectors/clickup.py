# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""ClickUp tasks, as Markdown."""

from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, HttpConnector, document


class ClickUpConnector(HttpConnector):
    """Tasks of ClickUp lists."""

    name = "clickup"
    API = "https://api.clickup.com/api/v2"

    def __init__(self, token: str, lists: list[str], acl: dict | None = None):
        if not lists:
            raise ValueError("clickup needs at least one list id")
        self.lists, self.acl = [str(x) for x in lists], acl
        self.headers = {"Authorization": token}

    def list_changes(self) -> Iterator[SourceDocument]:
        for list_id in self.lists:
            for page in range(MAX_PAGES):
                found = self.get_json(f"{self.API}/list/{list_id}/task", {"page": page, "include_closed": "true"})
                for task in found.get("tasks", []):
                    status = (task.get("status") or {}).get("status", "")
                    body = f"# {task['name']}\n\nStatus: {status}\n\n{task.get('description') or ''}"
                    yield document(
                        self,
                        f"clickup-{task['id']}",
                        task["name"],
                        body,
                        "text/markdown",
                        task.get("url", ""),
                        str(task.get("date_updated") or "") or None,
                    )
                if found.get("last_page", True) or not found.get("tasks"):
                    break
