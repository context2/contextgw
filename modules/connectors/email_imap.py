# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Email from an IMAP mailbox."""

import email
import imaplib
from collections.abc import Iterator
from email.header import decode_header, make_header
from email.message import Message

from contextgw.core.model import SourceDocument
from contextgw.providers.base import document


def _plain(message: Message) -> str:
    parts = [p for p in message.walk() if p.get_content_type() == "text/plain" and not p.get_filename()]
    return "\n".join(
        p.get_payload(decode=True).decode(p.get_content_charset() or "utf-8", errors="replace")
        for p in parts
        if p.get_payload(decode=True)
    )


class ImapConnector:
    """Messages of one IMAP folder, newest first, as plain text. The password is never logged."""

    name = "email"

    def __init__(
        self,
        host: str,
        user: str,
        password: str,
        folder: str = "INBOX",
        port: int = 993,
        ssl: bool = True,
        max_messages: int = 500,
        acl: dict | None = None,
    ):
        self.host, self.user, self.password, self.folder, self.port = host, user, password, folder, port
        self.ssl, self.max_messages, self.acl = ssl, max_messages, acl

    def _connect(self) -> imaplib.IMAP4:
        client = imaplib.IMAP4_SSL(self.host, self.port) if self.ssl else imaplib.IMAP4(self.host, self.port)
        client.login(self.user, self.password)
        return client

    def list_changes(self) -> Iterator[SourceDocument]:
        client = self._connect()
        try:
            client.select(self.folder, readonly=True)
            _, found = client.uid("search", None, "ALL")
            for uid in reversed((found[0] or b"").split()[-self.max_messages :]):
                _, data = client.uid("fetch", uid, "(RFC822)")
                message = email.message_from_bytes(data[0][1])
                subject = str(make_header(decode_header(message.get("Subject", "(no subject)"))))
                body = f"{subject}\nFrom {message.get('From', '')}\nDate {message.get('Date', '')}\n\n{_plain(message)}"
                yield document(
                    self,
                    f"email-{self.user}-{self.folder}-{uid.decode()}",
                    subject,
                    body,
                    "text/plain",
                    f"imap://{self.host}/{self.folder};UID={uid.decode()}",
                    message.get("Date"),
                )
        finally:
            client.logout()
