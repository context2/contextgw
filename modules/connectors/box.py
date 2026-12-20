# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Box files."""

from collections.abc import Iterator

from contextgw.connectors.cloudfiles import file_document, readable
from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, HttpConnector


class BoxConnector(HttpConnector):
    """Files in a Box folder and its subfolders; folder 0 is the whole account."""

    name = "box"
    API = "https://api.box.com/2.0"

    def __init__(self, token: str, folder: str = "0", acl: dict | None = None):
        self.folder, self.acl = str(folder), acl
        self.headers = {"Authorization": f"Bearer {token}"}

    def _files(self, folder: str) -> Iterator[dict]:
        for page in range(MAX_PAGES):
            found = self.get_json(
                f"{self.API}/folders/{folder}/items",
                {"limit": 1000, "offset": page * 1000, "fields": "id,type,name,modified_at,sha1"},
            )
            for item in found.get("entries", []):
                if item["type"] == "folder":
                    yield from self._files(item["id"])
                elif item["type"] == "file":
                    yield item
            if (page + 1) * 1000 >= found.get("total_count", 0):
                return

    def list_changes(self) -> Iterator[SourceDocument]:
        for item in self._files(self.folder):
            if readable(item["name"]):
                yield file_document(
                    self,
                    f"box-{item['id']}",
                    item["name"],
                    self.fetch(f"{self.API}/files/{item['id']}/content"),
                    f"https://app.box.com/file/{item['id']}",
                    item.get("modified_at"),
                    item.get("sha1"),
                )
