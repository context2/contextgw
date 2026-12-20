# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Egnyte files."""

import urllib.parse
from collections.abc import Iterator

from contextgw.connectors.cloudfiles import file_document, readable
from contextgw.core.model import SourceDocument
from contextgw.providers.base import HttpConnector


class EgnyteConnector(HttpConnector):
    """Files in an Egnyte folder and its subfolders."""

    name = "egnyte"

    def __init__(self, domain: str, token: str, path: str = "/Shared", acl: dict | None = None):
        host = domain if "." in domain else f"{domain}.egnyte.com"
        self.base, self.path, self.acl = f"https://{host}/pubapi/v1", "/" + path.strip("/"), acl
        self.headers = {"Authorization": f"Bearer {token}"}

    def _quote(self, path: str) -> str:
        return urllib.parse.quote(path, safe="/")

    def _files(self, folder: str) -> Iterator[dict]:
        found = self.get_json(f"{self.base}/fs{self._quote(folder)}")
        yield from found.get("files", [])
        for child in found.get("folders", []):
            yield from self._files(child["path"])

    def list_changes(self) -> Iterator[SourceDocument]:
        for item in self._files(self.path):
            if readable(item["name"]):
                yield file_document(
                    self,
                    f"egnyte-{item.get('entry_id') or item['path']}",
                    item["name"],
                    self.fetch(f"{self.base}/fs-content{self._quote(item['path'])}"),
                    f"{self.base.split('/pubapi')[0]}/app/index.do#storage/files/1{self._quote(item['path'])}",
                    str(item.get("last_modified") or "") or None,
                    item.get("checksum"),
                )
