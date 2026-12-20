# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Microsoft Teams and Outlook through Microsoft Graph."""

from collections.abc import Iterator
from itertools import groupby

from contextgw.core.model import SourceDocument
from contextgw.providers.base import TokenConnector, document


class GraphConnector(TokenConnector):
    """Microsoft Graph with an app registration's client credentials, or a token."""

    graph = "https://graph.microsoft.com/v1.0"
    login = "https://login.microsoftonline.com"

    def __init__(
        self,
        tenant: str | None = None,
        client_id: str | None = None,
        client_secret: str | None = None,
        token: str | None = None,
        acl: dict | None = None,
    ):
        if not token and not (tenant and client_id and client_secret):
            raise ValueError(f"{self.name} needs tenant, client_id and client_secret, or a token")
        self.tenant, self.client_id, self.client_secret, self.acl = tenant, client_id, client_secret, acl
        self.token, self.headers = token, {}

    def _token(self) -> tuple[str, float]:
        found = self.post(
            f"{self.login}/{self.tenant}/oauth2/v2.0/token",
            headers={},
            data={
                "client_id": self.client_id,
                "client_secret": self.client_secret,
                "grant_type": "client_credentials",
                "scope": "https://graph.microsoft.com/.default",
            },
        ).json()
        return found["access_token"], float(found.get("expires_in", 3600))

    def _pages(self, url: str) -> Iterator[dict]:
        while url:
            page = self.fetch_json(url)
            yield from page.get("value", [])
            url = page.get("@odata.nextLink")


def _sender(message: dict) -> str:
    return ((message.get("from") or {}).get("user") or {}).get("displayName", "")


class TeamsConnector(GraphConnector):
    """Channel messages of a Microsoft Teams team, one document per channel and day. Needs ChannelMessage.Read.All."""

    name = "teams"

    def __init__(self, team: str, channels: list[str] | None = None, **auth):
        super().__init__(**auth)
        self.team, self.channels = team, channels

    def list_changes(self) -> Iterator[SourceDocument]:
        for channel in self._pages(f"{self.graph}/teams/{self.team}/channels"):
            if self.channels and channel["displayName"] not in self.channels and channel["id"] not in self.channels:
                continue
            rows = sorted(
                self._pages(f"{self.graph}/teams/{self.team}/channels/{channel['id']}/messages?$top=50"),
                key=lambda m: m["createdDateTime"],
            )
            for day, group in groupby(rows, key=lambda m: m["createdDateTime"][:10]):
                messages = [m for m in group if (m.get("body") or {}).get("content")]
                if not messages:
                    continue
                body = f"<h1>{channel['displayName']}, {day}</h1>\n" + "".join(
                    f"<p><b>{_sender(m)}</b>: {m['body']['content']}</p>\n" for m in messages
                )
                yield document(
                    self,
                    f"teams-{channel['id']}-{day}",
                    f"{channel['displayName']}, {day}",
                    body,
                    "text/html",
                    messages[0].get("webUrl", ""),
                    messages[-1]["createdDateTime"],
                )


class OutlookConnector(GraphConnector):
    """Messages of one mailbox folder, from a start date if given. Needs Mail.Read."""

    name = "outlook"

    def __init__(self, user: str, folder: str = "inbox", since: str | None = None, max_messages: int = 2000, **auth):
        super().__init__(**auth)
        self.user, self.folder, self.since, self.max_messages = user, folder, since, max_messages

    def list_changes(self) -> Iterator[SourceDocument]:
        url = (
            f"{self.graph}/users/{self.user}/mailFolders/{self.folder}/messages?$top=50"
            "&$select=subject,body,receivedDateTime,webLink,from"
        )
        if self.since:
            url += f"&$filter=receivedDateTime ge {self.since}"
        for count, mail in enumerate(self._pages(url)):
            if count >= self.max_messages:
                return
            sender = ((mail.get("from") or {}).get("emailAddress") or {}).get("address", "")
            subject = mail.get("subject") or "(no subject)"
            content = (mail.get("body") or {}).get("content", "")
            kind = "text/html" if (mail.get("body") or {}).get("contentType") == "html" else "text/plain"
            body = (
                f"<h1>{subject}</h1>\n<p>From {sender}</p>\n{content}"
                if kind == "text/html"
                else f"{subject}\nFrom {sender}\n\n{content}"
            )
            yield document(
                self,
                f"outlook-{mail['id']}",
                subject,
                body,
                kind,
                mail.get("webLink", ""),
                mail.get("receivedDateTime"),
            )
