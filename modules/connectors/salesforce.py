# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Salesforce records through SOQL, as Markdown."""

from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, TokenConnector, document

PUBLISHED = "PublishStatus = 'Online'"
DEFAULT = {
    "Case": ["Id", "Subject", "Description", "LastModifiedDate"],
    "Knowledge__kav": ["Id", "Title", "Summary", "LastModifiedDate"],
}


class SalesforceConnector(TokenConnector):
    """Records of Salesforce objects (Cases and Knowledge articles by default); record sharing is not copied."""

    name = "salesforce"

    def __init__(
        self,
        instance_url: str,
        token: str | None = None,
        client_id: str | None = None,
        client_secret: str | None = None,
        objects: dict | None = None,
        version: str = "v60.0",
        acl: dict | None = None,
    ):
        if not token and not (client_id and client_secret):
            raise ValueError("salesforce needs a token, or client_id and client_secret")
        self.base, self.client_id, self.client_secret = instance_url.rstrip("/"), client_id, client_secret
        self.objects = objects or DEFAULT
        self.version, self.acl, self.token, self.headers = version, acl, token, {}

    def _token(self) -> tuple[str, float]:
        found = self.post(
            f"{self.base}/services/oauth2/token",
            headers={},
            data={"grant_type": "client_credentials", "client_id": self.client_id, "client_secret": self.client_secret},
        ).json()
        return found["access_token"], float(found.get("expires_in", 3600))

    def list_changes(self) -> Iterator[SourceDocument]:
        for kind, fields in self.objects.items():
            query = f"SELECT {', '.join(fields)} FROM {kind}"
            if kind.endswith("__kav"):  # a Knowledge article counts once published: no drafts, no archived ones
                query += f" WHERE {PUBLISHED}"
            url = f"{self.base}/services/data/{self.version}/query?q=" + _quote(query)
            for _ in range(MAX_PAGES):
                found = self.fetch_json(url)
                for row in found.get("records", []):
                    title = str(row.get(fields[1]) or row["Id"])
                    lines = [f"- {key}: {value}" for key, value in row.items() if key != "attributes" and value]
                    yield document(
                        self,
                        f"salesforce-{kind}-{row['Id']}",
                        title,
                        f"# {title}\n\n" + "\n".join(lines),
                        "text/markdown",
                        f"{self.base}/{row['Id']}",
                        row.get("LastModifiedDate"),
                    )
                if found.get("done", True) or not found.get("nextRecordsUrl"):
                    break
                url = self.base + found["nextRecordsUrl"]


def _quote(query: str) -> str:
    import urllib.parse

    return urllib.parse.quote(query, safe="")
