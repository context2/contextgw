# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Zoom meeting transcripts."""

from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, TokenConnector, basic_auth, document


class ZoomConnector(TokenConnector):
    """Transcripts (VTT) of cloud recordings, through a Server-to-Server OAuth app."""

    name = "zoom"
    API = "https://api.zoom.us/v2"

    def __init__(
        self,
        account_id: str,
        client_id: str,
        client_secret: str,
        user: str = "me",
        from_date: str | None = None,
        acl: dict | None = None,
    ):
        self.account_id, self.client_id, self.client_secret = account_id, client_id, client_secret
        self.user, self.from_date, self.acl, self.headers = user, from_date, acl, {}

    def _token(self) -> tuple[str, float]:
        found = self.post(
            f"https://zoom.us/oauth/token?grant_type=account_credentials&account_id={self.account_id}",
            headers=basic_auth(self.client_id, self.client_secret),
        ).json()
        return found["access_token"], float(found.get("expires_in", 3600))

    def list_changes(self) -> Iterator[SourceDocument]:
        token = ""
        for _ in range(MAX_PAGES):
            query = f"page_size=300&from={self.from_date}" if self.from_date else "page_size=300"
            found = self.fetch_json(
                f"{self.API}/users/{self.user}/recordings?{query}" + (f"&next_page_token={token}" if token else "")
            )
            for meeting in found.get("meetings", []):
                for file in meeting.get("recording_files", []):
                    if file.get("file_type") != "TRANSCRIPT" and file.get("recording_type") != "audio_transcript":
                        continue
                    text = self.fetch(file["download_url"]).decode(errors="replace")
                    yield document(
                        self,
                        f"zoom-{meeting['uuid']}-{file['id']}",
                        meeting.get("topic", "Meeting"),
                        f"{meeting.get('topic', 'Meeting')}\n\n{text}",
                        "text/plain",
                        meeting.get("share_url", ""),
                        meeting.get("start_time"),
                    )
            token = found.get("next_page_token")
            if not token:
                return
