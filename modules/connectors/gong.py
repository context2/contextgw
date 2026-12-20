# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Gong call transcripts, as Markdown."""

from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, HttpConnector, basic_auth, document


class GongConnector(HttpConnector):
    """Transcripts of Gong calls, optionally from a start date."""

    name = "gong"

    def __init__(
        self,
        access_key: str,
        access_secret: str,
        from_date: str | None = None,
        base_url: str = "https://api.gong.io",
        acl: dict | None = None,
    ):
        self.base, self.from_date, self.acl = base_url.rstrip("/"), from_date, acl
        self.headers = basic_auth(access_key, access_secret)

    def list_changes(self) -> Iterator[SourceDocument]:
        cursor = None
        for _ in range(MAX_PAGES):
            params = {
                **({"fromDateTime": self.from_date} if self.from_date else {}),
                **({"cursor": cursor} if cursor else {}),
            }
            calls = self.get_json(f"{self.base}/v2/calls", params)
            by_id = {c["id"]: c for c in calls.get("calls", [])}
            if by_id:
                found = self.send_json("POST", f"{self.base}/v2/calls/transcript", {"filter": {"callIds": list(by_id)}})
                for item in found.get("callTranscripts", []):
                    call = by_id.get(item["callId"], {})
                    lines = [
                        f"{s.get('text', '')}" for part in item.get("transcript", []) for s in part.get("sentences", [])
                    ]
                    title = call.get("title") or item["callId"]
                    yield document(
                        self,
                        f"gong-{item['callId']}",
                        title,
                        f"# {title}\n\n" + "\n".join(lines),
                        "text/markdown",
                        call.get("url", ""),
                        call.get("started"),
                    )
            cursor = (calls.get("records") or {}).get("cursor")
            if not cursor:
                return
