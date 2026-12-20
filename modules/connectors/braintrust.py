# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Braintrust datasets, one document per record."""

import json
from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, HttpConnector, document


class BraintrustConnector(HttpConnector):
    """Records of Braintrust datasets: all of a project's datasets, or the named ones."""

    name = "braintrust"

    def __init__(
        self,
        token: str,
        project: str | None = None,
        datasets: list[str] | None = None,
        base_url: str = "https://api.braintrust.dev",
        acl: dict | None = None,
    ):
        self.base, self.project, self.datasets, self.acl = base_url.rstrip("/"), project, datasets or [], acl
        self.headers = {"Authorization": f"Bearer {token}"}

    def _datasets(self) -> Iterator[dict]:
        params: dict = {"limit": 100, **({"project_name": self.project} if self.project else {})}
        for _ in range(MAX_PAGES):
            found = self.get_json(f"{self.base}/v1/dataset", params)
            rows = found.get("objects", [])
            yield from (d for d in rows if not self.datasets or d["name"] in self.datasets)
            if len(rows) < 100:
                return
            params = {**params, "starting_after": rows[-1]["id"]}

    def list_changes(self) -> Iterator[SourceDocument]:
        for dataset in self._datasets():
            cursor = None
            for _ in range(MAX_PAGES):
                found = self.send_json(
                    "POST",
                    f"{self.base}/v1/dataset/{dataset['id']}/fetch",
                    {"limit": 100, **({"cursor": cursor} if cursor else {})},
                )
                for event in found.get("events", []):
                    body = (
                        f"# {dataset['name']}\n\n## Input\n\n{_text(event.get('input'))}\n\n## Expected\n\n"
                        f"{_text(event.get('expected'))}\n\n## Metadata\n\n{_text(event.get('metadata'))}"
                    )
                    yield document(
                        self,
                        f"braintrust-{dataset['id']}-{event['id']}",
                        f"{dataset['name']} {event['id']}"[:120],
                        body,
                        "text/markdown",
                        f"https://www.braintrust.dev/app/datasets/{dataset['id']}",
                        event.get("created"),
                    )
                cursor = found.get("cursor")
                if not cursor or not found.get("events"):
                    break


def _text(value) -> str:
    return value if isinstance(value, str) else json.dumps(value, indent=2, sort_keys=True)
