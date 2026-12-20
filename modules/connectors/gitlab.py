# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""GitLab projects on gitlab.com or your own server."""

import urllib.parse
from collections.abc import Iterator
from pathlib import Path

from contextgw.core.model import SourceDocument
from contextgw.providers.base import TYPES, HttpConnector, document, title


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
            yield document(self, f"{self.project}/{Path(p).with_suffix('').as_posix()}", title(p), raw.decode(
                errors="replace"), TYPES.get(Path(p).suffix.lower(), "text/plain"),
                f"{self.base}/{self.project}/-/blob/{self.ref}/{p}", version=item["id"])
