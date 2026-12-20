# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Dropbox files."""

import json
from collections.abc import Iterator

from contextgw.connectors.cloudfiles import file_document, readable
from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, HttpConnector


class DropboxConnector(HttpConnector):
    """Files in a Dropbox folder and everything under it."""

    name = "dropbox"

    def __init__(self, token: str, path: str = "", acl: dict | None = None):
        self.path, self.acl = "/" + path.strip("/") if path.strip("/") else "", acl
        self.headers = {"Authorization": f"Bearer {token}"}

    def _entries(self) -> Iterator[dict]:
        found = self.send_json(
            "POST",
            "https://api.dropboxapi.com/2/files/list_folder",
            {"path": self.path, "recursive": True, "limit": 1000},
        )
        for _ in range(MAX_PAGES):
            yield from found.get("entries", [])
            if not found.get("has_more"):
                return
            found = self.send_json(
                "POST", "https://api.dropboxapi.com/2/files/list_folder/continue", {"cursor": found["cursor"]}
            )

    def list_changes(self) -> Iterator[SourceDocument]:
        for entry in self._entries():
            if entry.get(".tag") != "file" or not readable(entry["name"]):
                continue
            content = self.post(
                "https://content.dropboxapi.com/2/files/download",
                headers={**self.headers, "Dropbox-API-Arg": json.dumps({"path": entry["path_lower"]})},
            ).content
            yield file_document(
                self,
                f"dropbox-{entry['id']}",
                entry["name"],
                content,
                f"https://www.dropbox.com/home{entry['path_display']}",
                entry.get("server_modified"),
                entry.get("rev"),
            )
