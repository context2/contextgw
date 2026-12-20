# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Linear issues, as Markdown."""

from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, HttpConnector, document

QUERY = """query($after: String, $team: ID) {
  issues(first: 100, after: $after, filter: {team: {id: {eq: $team}}}) {
    nodes { id identifier title description url updatedAt state { name } }
    pageInfo { hasNextPage endCursor } } }"""
ALL = QUERY.replace(", filter: {team: {id: {eq: $team}}}", "").replace(", $team: ID", "")


class LinearConnector(HttpConnector):
    """Issues of a Linear workspace, or of one team."""

    name = "linear"
    API = "https://api.linear.app/graphql"

    def __init__(self, token: str, team: str | None = None, acl: dict | None = None):
        self.team, self.acl = team, acl
        self.headers = {"Authorization": token}

    def list_changes(self) -> Iterator[SourceDocument]:
        after = None
        for _ in range(MAX_PAGES):
            variables = {"after": after, **({"team": self.team} if self.team else {})}
            found = self.graphql(self.API, QUERY if self.team else ALL, variables)["issues"]
            for issue in found["nodes"]:
                head = f"# {issue['identifier']}: {issue['title']}\n\nState: {issue['state']['name']}"
                body = f"{head}\n\n{issue.get('description') or ''}"
                yield document(
                    self,
                    f"linear-{issue['identifier']}",
                    f"{issue['identifier']}: {issue['title']}",
                    body,
                    "text/markdown",
                    issue["url"],
                    issue.get("updatedAt"),
                )
            if not found["pageInfo"]["hasNextPage"]:
                return
            after = found["pageInfo"]["endCursor"]
