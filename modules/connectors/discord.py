# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Discord channel messages, grouped by day, as Markdown."""

from collections.abc import Iterator
from itertools import groupby

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, HttpConnector, document


class DiscordConnector(HttpConnector):
    """Messages of Discord channels a bot may read, one document per channel and day."""

    name = "discord"
    API = "https://discord.com/api/v10"

    def __init__(self, token: str, channels: list[str], max_messages: int = 2000, acl: dict | None = None):
        if not channels:
            raise ValueError("discord needs at least one channel id")
        self.channels, self.max_messages, self.acl = [str(c) for c in channels], max_messages, acl
        self.headers = {"Authorization": f"Bot {token}"}

    def _messages(self, channel: str) -> Iterator[dict]:
        before, seen = None, 0
        for _ in range(MAX_PAGES):
            rows = self.get_json(
                f"{self.API}/channels/{channel}/messages", {"limit": 100, **({"before": before} if before else {})}
            )
            yield from rows
            seen += len(rows)
            if len(rows) < 100 or seen >= self.max_messages:
                return
            before = rows[-1]["id"]

    def list_changes(self) -> Iterator[SourceDocument]:
        for channel in self.channels:
            name = self.get_json(f"{self.API}/channels/{channel}").get("name", channel)
            rows = sorted(self._messages(channel), key=lambda m: m["timestamp"])
            for day, group in groupby(rows, key=lambda m: m["timestamp"][:10]):
                messages = list(group)
                body = f"# #{name}, {day}\n\n" + "\n\n".join(
                    f"**{m['author']['username']}**: {m.get('content', '')}" for m in messages if m.get("content")
                )
                yield document(
                    self,
                    f"discord-{channel}-{day}",
                    f"#{name}, {day}",
                    body,
                    "text/markdown",
                    f"https://discord.com/channels/@me/{channel}",
                    messages[-1]["timestamp"],
                )
