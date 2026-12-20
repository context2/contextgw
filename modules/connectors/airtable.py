# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Airtable records, one document per record."""

import json
from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, HttpConnector, document


class AirtableConnector(HttpConnector):
    """Records of Airtable tables; a title field names each record."""

    name = "airtable"
    API = "https://api.airtable.com/v0"

    def __init__(self, token: str, base: str, tables: list[str], title_field: str = "Name", acl: dict | None = None):
        if not tables:
            raise ValueError("airtable needs at least one table")
        self.base, self.tables, self.title_field, self.acl = base, tables, title_field, acl
        self.headers = {"Authorization": f"Bearer {token}"}

    def list_changes(self) -> Iterator[SourceDocument]:
        for table in self.tables:
            offset = None
            for _ in range(MAX_PAGES):
                found = self.get_json(
                    f"{self.API}/{self.base}/{table}", {"pageSize": 100, **({"offset": offset} if offset else {})}
                )
                for record in found.get("records", []):
                    fields = record.get("fields", {})
                    name = str(fields.get(self.title_field) or record["id"])
                    lines = [
                        f"- {key}: {value if isinstance(value, str) else json.dumps(value)}"
                        for key, value in fields.items()
                    ]
                    yield document(
                        self,
                        f"airtable-{record['id']}",
                        name,
                        f"# {name}\n\n" + "\n".join(lines),
                        "text/markdown",
                        f"https://airtable.com/{self.base}/{table}/{record['id']}",
                        record.get("createdTime"),
                    )
                offset = found.get("offset")
                if not offset:
                    break
