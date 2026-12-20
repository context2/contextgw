# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Gmail messages."""

import base64
import json
import time
import urllib.parse
from collections.abc import Iterator

import jwt

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, TokenConnector, document


def _text(part: dict) -> tuple[str, str]:
    """The best text in a message part: HTML, else plain text."""
    found = {}
    stack = [part]
    while stack:
        current = stack.pop()
        data = (current.get("body") or {}).get("data")
        if data and current.get("mimeType") in ("text/html", "text/plain"):
            found.setdefault(
                current["mimeType"], base64.urlsafe_b64decode(data + "=" * (-len(data) % 4)).decode(errors="replace")
            )
        stack += current.get("parts") or []
    return ("text/html", found["text/html"]) if "text/html" in found else ("text/plain", found.get("text/plain", ""))


class GmailConnector(TokenConnector):
    """Messages of one mailbox that match a Gmail search; a service account with delegation, or a token, signs in."""

    name = "gmail"
    API = "https://gmail.googleapis.com/gmail/v1/users"

    def __init__(
        self,
        user: str = "me",
        query: str = "",
        credentials: str | dict | None = None,
        token: str | None = None,
        max_messages: int = 2000,
        acl: dict | None = None,
    ):
        if not token and not credentials:
            raise ValueError("gmail needs service account credentials or a token")
        self.user, self.query, self.max_messages, self.acl = user, query, max_messages, acl
        self.credentials = json.loads(credentials) if isinstance(credentials, str) else credentials
        self.token, self.headers = token, {}

    def _token(self) -> tuple[str, float]:
        account = self.credentials
        uri, now = account.get("token_uri", "https://oauth2.googleapis.com/token"), int(time.time())
        claims = {
            "iss": account["client_email"],
            "aud": uri,
            "iat": now,
            "exp": now + 3600,
            "sub": self.user,
            "scope": "https://www.googleapis.com/auth/gmail.readonly",
        }
        assertion = jwt.encode(
            claims, account["private_key"], algorithm="RS256", headers={"kid": account.get("private_key_id", "")}
        )
        found = self.post(
            uri, headers={}, data={"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": assertion}
        ).json()
        return found["access_token"], float(found.get("expires_in", 3600))

    def list_changes(self) -> Iterator[SourceDocument]:
        listed, token = 0, None
        for _ in range(MAX_PAGES):
            params = {"maxResults": 100, "q": self.query, **({"pageToken": token} if token else {})}
            found = self.fetch_json(f"{self.API}/{self.user}/messages?{urllib.parse.urlencode(params)}")
            for item in found.get("messages", []):
                if listed >= self.max_messages:
                    return
                listed += 1
                message = self.fetch_json(f"{self.API}/{self.user}/messages/{item['id']}?format=full")
                headers = {h["name"].lower(): h["value"] for h in message["payload"].get("headers", [])}
                subject = headers.get("subject") or "(no subject)"
                kind, content = _text(message["payload"])
                body = (
                    f"<h1>{subject}</h1>\n<p>From {headers.get('from', '')}</p>\n{content}"
                    if kind == "text/html"
                    else f"{subject}\nFrom {headers.get('from', '')}\n\n{content}"
                )
                yield document(
                    self,
                    f"gmail-{item['id']}",
                    subject,
                    body,
                    kind,
                    f"https://mail.google.com/mail/u/0/#all/{item['id']}",
                    str(message.get("internalDate") or "") or None,
                )
            token = found.get("nextPageToken")
            if not token:
                return
