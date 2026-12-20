# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""HubSpot CRM records, as Markdown."""

from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, HttpConnector, document

PROPERTIES = {
    "tickets": ["subject", "content", "hs_lastmodifieddate"],
    "notes": ["hs_note_body", "hs_lastmodifieddate"],
    "companies": ["name", "description", "hs_lastmodifieddate"],
    "deals": ["dealname", "description", "hs_lastmodifieddate"],
    "contacts": ["firstname", "lastname", "hs_lastmodifieddate"],
}
TITLE = {
    "tickets": "subject",
    "notes": "hs_note_body",
    "companies": "name",
    "deals": "dealname",
    "contacts": "firstname",
}


class HubSpotConnector(HttpConnector):
    """HubSpot objects (tickets, notes, companies, deals or contacts), one document each."""

    name = "hubspot"
    API = "https://api.hubapi.com"

    def __init__(self, token: str, objects: list[str] | None = None, acl: dict | None = None):
        self.objects = objects or ["tickets", "notes"]
        unknown = [o for o in self.objects if o not in PROPERTIES]
        if unknown:
            raise ValueError(f"hubspot cannot read {unknown[0]}: use {', '.join(PROPERTIES)}")
        self.acl = acl
        self.headers = {"Authorization": f"Bearer {token}"}

    def list_changes(self) -> Iterator[SourceDocument]:
        for kind in self.objects:
            after = None
            for _ in range(MAX_PAGES):
                found = self.get_json(
                    f"{self.API}/crm/v3/objects/{kind}",
                    {"limit": 100, "properties": ",".join(PROPERTIES[kind]), **({"after": after} if after else {})},
                )
                for row in found.get("results", []):
                    props = row.get("properties", {})
                    name = str(props.get(TITLE[kind]) or f"{kind} {row['id']}")[:120]
                    lines = [f"- {key}: {value}" for key, value in props.items() if value]
                    yield document(
                        self,
                        f"hubspot-{kind}-{row['id']}",
                        name,
                        f"# {name}\n\n" + "\n".join(lines),
                        "text/markdown",
                        f"https://app.hubspot.com/contacts/{kind}/{row['id']}",
                        row.get("updatedAt"),
                    )
                after = (found.get("paging") or {}).get("next", {}).get("after")
                if not after:
                    break
