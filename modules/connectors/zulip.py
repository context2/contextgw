# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Zulip stream messages, grouped by topic, as Markdown."""

import json
from collections.abc import Iterator
from itertools import groupby

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, HttpConnector, basic_auth, document


class ZulipConnector(HttpConnector):
    """Messages of public Zulip streams, one document per stream topic."""

    name = "zulip"

    def __init__(self, base_url: str, email: str, api_key: str, streams: list[str], acl: dict | None = None):
        if not streams:
            raise ValueError("zulip needs at least one stream")
        self.base, self.streams, self.acl = base_url.rstrip("/"), streams, acl
        self.headers = basic_auth(email, api_key)

    def _messages(self, stream: str) -> Iterator[dict]:
        anchor = "oldest"
        for _ in range(MAX_PAGES):
            found = self.get_json(
                f"{self.base}/api/v1/messages",
                {
                    "anchor": anchor,
                    "num_before": 0,
                    "num_after": 1000,
                    "apply_markdown": "false",
                    "narrow": json.dumps([{"operator": "stream", "operand": stream}]),
                },
            )
            rows = [m for m in found.get("messages", []) if str(m["id"]) != str(anchor)]
            yield from rows
            if found.get("found_newest", True) or not rows:
                return
            anchor = rows[-1]["id"]

    def list_changes(self) -> Iterator[SourceDocument]:
        for stream in self.streams:
            ordered = sorted(self._messages(stream), key=lambda m: m["subject"])
            for topic, group in groupby(ordered, key=lambda m: m["subject"]):
                rows = list(group)
                body = f"# {stream} > {topic}\n\n" + "\n\n".join(
                    f"**{m['sender_full_name']}**: {m['content']}" for m in rows
                )
                yield document(
                    self,
                    f"zulip-{stream}-{topic}",
                    f"{stream} > {topic}",
                    body,
                    "text/markdown",
                    f"{self.base}/#narrow/stream/{stream}/topic/{topic}",
                    str(rows[-1].get("timestamp", "")) or None,
                )
