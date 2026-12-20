# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Public Slack channels, one document per channel and day."""

import time
import urllib.parse
from collections.abc import Iterator
from datetime import UTC, datetime

from contextgw.core.model import SourceDocument
from contextgw.providers.base import HttpConnector, document, iso


class SlackConnector(HttpConnector):
    """Messages of public Slack channels, one document per channel and day, for the last `days` days."""

    name = "slack"
    API = "https://slack.com/api"

    def __init__(self, channels: list[str], token: str | None = None, days: int = 90, acl: dict | None = None):
        self.channels, self.days, self.acl = channels, days, acl
        self.headers = {"Authorization": f"Bearer {token}"}

    def _call(self, method: str, **params) -> dict:
        found = self.fetch_json(f"{self.API}/{method}?{urllib.parse.urlencode(params)}")
        if not found.get("ok"):
            raise ValueError(f"Slack {method} failed: {found.get('error')}")
        return found

    def _pages(self, method: str, **params) -> Iterator[dict]:
        while True:
            found = self._call(method, limit=200, **params)
            yield from found["messages"]
            params["cursor"] = found.get("response_metadata", {}).get("next_cursor")
            if not params["cursor"]:
                return

    def list_changes(self) -> Iterator[SourceDocument]:
        oldest = int(time.time()) - self.days * 86400
        for channel in self.channels:
            info = self._call("conversations.info", channel=channel)["channel"]
            if info.get("is_private") or info.get("is_im") or info.get("is_mpim"):
                raise ValueError(f"Slack channel {channel} is not public; only public channels are read")
            days: dict[str, list[tuple[float, str]]] = {}
            for message in self._pages("conversations.history", channel=channel, oldest=oldest):
                thread = ([message] if not message.get("reply_count")
                          else self._pages("conversations.replies", channel=channel, ts=message["ts"]))
                day = datetime.fromtimestamp(float(message["ts"]), UTC).strftime("%Y-%m-%d")
                days.setdefault(day, []).extend((float(m["ts"]), m.get("text", "")) for m in thread if m.get("text"))
            for day, messages in sorted(days.items()):
                body = f"# #{info['name']} on {day}\n\n" + "\n\n".join(text for _, text in sorted(messages))
                yield document(self, f"slack-{channel}-{day}", f"#{info['name']} {day}", body, "text/markdown",
                                f"https://slack.com/app_redirect?channel={channel}", iso(max(messages)[0]))
