# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Asana tasks, as Markdown."""

from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, HttpConnector, document


class AsanaConnector(HttpConnector):
    """Tasks of Asana projects: the listed projects, or every project of a workspace."""

    name = "asana"
    API = "https://app.asana.com/api/1.0"

    def __init__(
        self, token: str, projects: list[str] | None = None, workspace: str | None = None, acl: dict | None = None
    ):
        if not projects and not workspace:
            raise ValueError("asana needs projects or a workspace")
        self.projects, self.workspace, self.acl = [str(p) for p in projects or []], workspace, acl
        self.headers = {"Authorization": f"Bearer {token}"}

    def _data(self, path: str, params: dict) -> Iterator[dict]:
        offset = None
        for _ in range(MAX_PAGES):
            found = self.get_json(
                f"{self.API}/{path}", {**params, "limit": 100, **({"offset": offset} if offset else {})}
            )
            yield from found.get("data", [])
            offset = (found.get("next_page") or {}).get("offset")
            if not offset:
                return

    def list_changes(self) -> Iterator[SourceDocument]:
        projects = self.projects or [p["gid"] for p in self._data("projects", {"workspace": self.workspace})]
        fields = "name,notes,modified_at,permalink_url,completed"
        for project in projects:
            for task in self._data("tasks", {"project": project, "opt_fields": fields}):
                state = "completed" if task.get("completed") else "open"
                yield document(
                    self,
                    f"asana-{task['gid']}",
                    task["name"],
                    f"# {task['name']}\n\nStatus: {state}\n\n{task.get('notes') or ''}",
                    "text/markdown",
                    task.get("permalink_url", ""),
                    task.get("modified_at"),
                )
