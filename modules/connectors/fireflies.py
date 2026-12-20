# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Fireflies meeting transcripts, as Markdown."""

from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, HttpConnector, document

QUERY = """query($limit: Int, $skip: Int) {
  transcripts(limit: $limit, skip: $skip) {
    id title date transcript_url sentences { speaker_name text } } }"""


class FirefliesConnector(HttpConnector):
    """Transcripts of the meetings a Fireflies API key may read."""

    name = "fireflies"
    API = "https://api.fireflies.ai/graphql"

    def __init__(self, token: str, acl: dict | None = None):
        self.acl = acl
        self.headers = {"Authorization": f"Bearer {token}"}

    def list_changes(self) -> Iterator[SourceDocument]:
        for page in range(MAX_PAGES):
            rows = self.graphql(self.API, QUERY, {"limit": 50, "skip": page * 50}).get("transcripts") or []
            for row in rows:
                lines = [f"**{s['speaker_name']}**: {s['text']}" for s in row.get("sentences") or []]
                yield document(
                    self,
                    f"fireflies-{row['id']}",
                    row["title"],
                    f"# {row['title']}\n\n" + "\n\n".join(lines),
                    "text/markdown",
                    row.get("transcript_url", ""),
                    str(row.get("date") or "") or None,
                )
            if len(rows) < 50:
                return
