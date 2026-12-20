# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Bitbucket Cloud repository files."""

from collections.abc import Iterator
from pathlib import Path

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, TYPES, HttpConnector, basic_auth, document, title


class BitbucketConnector(HttpConnector):
    """Documents and code of a Bitbucket Cloud repository, at a branch."""

    name = "bitbucket"
    API = "https://api.bitbucket.org/2.0"

    def __init__(
        self,
        repo: str,
        user: str | None = None,
        token: str | None = None,
        path: str = "",
        ref: str = "main",
        acl: dict | None = None,
    ):
        if "/" not in repo:
            raise ValueError("bitbucket needs repo as workspace/repository")
        self.repo, self.path, self.ref, self.acl = repo, path.strip("/"), ref, acl
        self.headers = (
            basic_auth(user, token) if user and token else ({"Authorization": f"Bearer {token}"} if token else {})
        )

    def _files(self, directory: str) -> Iterator[dict]:
        url = f"{self.API}/repositories/{self.repo}/src/{self.ref}/{directory}".rstrip("/") + "/?pagelen=100"
        for _ in range(MAX_PAGES):
            page = self.fetch_json(url)
            for item in page.get("values", []):
                if item["type"] == "commit_directory":
                    yield from self._files(item["path"])
                elif item["type"] == "commit_file":
                    yield item
            url = page.get("next")
            if not url:
                return

    def list_changes(self) -> Iterator[SourceDocument]:
        for item in self._files(self.path):
            ext = Path(item["path"]).suffix.lower()
            if ext not in TYPES:
                continue
            content = self.fetch(f"{self.API}/repositories/{self.repo}/src/{self.ref}/{item['path']}")
            yield document(
                self,
                f"bitbucket/{self.repo}/{Path(item['path']).with_suffix('').as_posix()}",
                title(item["path"]),
                content,
                TYPES[ext],
                f"https://bitbucket.org/{self.repo}/src/{self.ref}/{item['path']}",
                None,  # the listing carries no date; the commit hash below changes with the file
                version=(item.get("commit") or {}).get("hash"),
            )
