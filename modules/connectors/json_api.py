# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Any JSON API, mapped to documents with JSONPath."""

import json
from collections.abc import Iterator

from jsonpath_ng.ext import parse as jsonpath

from contextgw.core.model import SourceDocument
from contextgw.providers.base import PUBLIC, HttpConnector, sha256
from contextgw.providers.resilience import public_url


class JsonConnector(HttpConnector):
    """Any JSON API: `items` is a JSONPath to the records, and `fields` maps id, title, content, url and updated to
    JSONPaths inside each record. Give each one in a space its own `name`, since sync tracks deletions per name."""

    def __init__(self, url: str, items: str = "$[*]", fields: dict | None = None, headers: dict | None = None,
                 acl: dict | None = None, content_type: str = "text/markdown", name: str = "json"):
        self.url = url
        self.items = items
        self.acl = acl
        self.content_type = content_type
        self.name = name
        self.fields = {"id": "id", "title": "title", "content": "content", "url": "url", "updated": "updated",
                       **(fields or {})}
        self.headers = headers or {}

    def list_changes(self) -> Iterator[SourceDocument]:
        response = self.fetch_json(self.url)
        for match in jsonpath(self.items).find(response):
            record = match.value
            got = {field: self._first(path, record) for field, path in self.fields.items()}
            body = str(got["content"] or "").encode()
            yield SourceDocument(
                document_id=str(got["id"]), title=str(got["title"] or got["id"]), content=body,
                content_type=self.content_type, acl=self.acl or PUBLIC,
                metadata={"source": self.name, "source_url": public_url(str(got["url"] or self.url)),
                          **({"last_updated": str(got["updated"])} if got["updated"] else {})},
                content_hash=sha256(body + json.dumps(self.acl).encode()))

    @staticmethod
    def _first(path: str, record) -> object:
        """The first value `path` finds in `record`, or None."""
        found = jsonpath(path).find(record)
        return found[0].value if found else None
