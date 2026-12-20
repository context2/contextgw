# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Jira Cloud projects. Issues with a security level are skipped, since that level is not copied."""

import base64
import urllib.parse
from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import HttpConnector, document


class JiraConnector(HttpConnector):
    """Issues of a Jira Cloud project. Issues with a security level are skipped, since that level is not copied."""

    name = "jira"

    def __init__(self, base_url: str, project: str, user: str, token: str | None = None, acl: dict | None = None):
        self.base, self.project, self.acl = base_url.rstrip("/"), project, acl
        self.headers = {"Authorization": "Basic " + base64.b64encode(f"{user}:{token}".encode()).decode()}

    def list_changes(self) -> Iterator[SourceDocument]:
        query = {"jql": f'project = "{self.project}" ORDER BY key', "maxResults": 100,
                 "fields": "summary,description,updated,status,security"}
        while True:
            page = self.fetch_json(f"{self.base}/rest/api/2/search/jql?{urllib.parse.urlencode(query)}")
            for issue in page["issues"]:
                fields = issue["fields"]
                if fields.get("security"):
                    continue
                status = (fields.get("status") or {}).get("name", "")
                body = f"# {issue['key']}: {fields['summary']}\n\nStatus: {status}\n\n{fields.get('description') or ''}"
                yield document(self, f"jira-{issue['key']}", f"{issue['key']}: {fields['summary']}", body,
                                "text/markdown", f"{self.base}/browse/{issue['key']}", fields.get("updated"))
            if not page.get("nextPageToken"):
                return
            query["nextPageToken"] = page["nextPageToken"]
