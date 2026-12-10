# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""SharePoint and OneDrive through Microsoft Graph. Each file's own permissions become its access list; a
file whose permissions cannot be mapped to a grant is skipped, never made public."""

import logging
import urllib.parse
from collections.abc import Iterator
from pathlib import Path

from contextgw.core.model import SourceDocument
from contextgw.providers.base import TYPES, TokenConnector, document, source_acl

log = logging.getLogger("contextgw")


READABLE = {".md", ".txt", ".html", ".htm", ".csv", ".pdf", ".docx"}


class SharePointConnector(TokenConnector):
    """Files in a SharePoint document library or a OneDrive, through Microsoft Graph. Give one of `drive` (a drive
    id), `site` (`host:/sites/name`, its default library) or `user` (that user's OneDrive)."""

    name = "sharepoint"

    def __init__(self, tenant: str | None = None, client_id: str | None = None, client_secret: str | None = None,
                 drive: str | None = None, site: str | None = None, user: str | None = None, path: str = "",
                 groups: dict | None = None, users: str = "email", links: bool = False,
                 extensions: list[str] | None = None, token: str | None = None,
                 graph: str = "https://graph.microsoft.com/v1.0", login: str = "https://login.microsoftonline.com"):
        if sum(bool(x) for x in (drive, site, user)) != 1:
            raise ValueError("sharepoint needs exactly one of drive, site or user")
        if not token and not (tenant and client_id and client_secret):
            raise ValueError("sharepoint needs tenant, client_id and client_secret, or a token")
        self.tenant, self.client_id, self.client_secret = tenant, client_id, client_secret
        self.drive, self.site, self.user = drive, site, user
        self.path = "/" + path.strip("/") if path.strip("/") else ""
        self.groups = {str(k): v for k, v in (groups or {}).items()}  # Entra object id or display name -> group name
        self.users, self.links = users, links
        self.extensions = {e.lower() for e in (extensions or READABLE)}
        self.graph, self.login = graph.rstrip("/"), login.rstrip("/")
        self.token = token
        self.headers = {}

    def _token(self) -> tuple[str, float]:
        found = self.post(f"{self.login}/{self.tenant}/oauth2/v2.0/token", headers={}, data={
            "client_id": self.client_id, "client_secret": self.client_secret, "grant_type": "client_credentials",
            "scope": "https://graph.microsoft.com/.default"}).json()
        return found["access_token"], float(found.get("expires_in", 3600))

    def _drive_id(self) -> str:
        if self.drive:
            return self.drive
        if self.user:
            return self.fetch_json(f"{self.graph}/users/{urllib.parse.quote(self.user)}/drive")["id"]
        site = self.fetch_json(f"{self.graph}/sites/{self.site}")["id"]
        return self.fetch_json(f"{self.graph}/sites/{site}/drive")["id"]

    def _pages(self, url: str) -> Iterator[dict]:
        while url:
            page = self.fetch_json(url)
            yield from page.get("value", [])
            url = page.get("@odata.nextLink")

    def _items(self, drive: str) -> Iterator[dict]:
        """Every file in the drive, or under `path`. A delta query without a token lists a whole drive; delta works
        only on the root in SharePoint, so a folder is walked through its children instead."""
        if not self.path:
            yield from self._pages(f"{self.graph}/drives/{drive}/root/delta")
            return
        pending = [f"{self.graph}/drives/{drive}/root:{urllib.parse.quote(self.path)}:/children"]
        while pending:
            for item in self._pages(pending.pop()):
                if "folder" in item:
                    pending.append(f"{self.graph}/drives/{drive}/items/{item['id']}/children")
                else:
                    yield item

    def _group(self, identity: dict, site: bool) -> str | None:
        key = next((identity[k] for k in ("id", "displayName") if str(identity.get(k)) in self.groups), None)
        if key is not None:
            return f"group:{self.groups[str(key)]}"
        if site or not identity.get("id"):  # SharePoint site groups have no identity outside the site
            return None
        return f"group:{identity['id']}"  # Entra tokens carry group object ids in their groups claim

    def _user(self, identity: dict) -> str | None:
        login = identity.get("loginName", "")
        email = identity.get("email") or (login.rsplit("|", 1)[-1] if "@" in login else None)
        value = email if self.users == "email" else identity.get("id")
        return f"user:{value}" if value else None

    def _acl(self, drive: str, item_id: str) -> dict | None:
        grants, everyone = [], False
        for permission in self.fetch_json(f"{self.graph}/drives/{drive}/items/{item_id}/permissions").get("value", []):
            link = permission.get("link") or {}
            if link.get("scope") in ("anonymous", "organization"):
                everyone = everyone or self.links
                continue
            for identities in [permission.get("grantedToV2") or {}, *(permission.get("grantedToIdentitiesV2") or [])]:
                for kind, identity in identities.items():
                    grant = None
                    if kind in ("group", "siteGroup"):
                        grant = self._group(identity, site=kind == "siteGroup")
                    elif kind in ("user", "siteUser"):
                        grant = self._user(identity)
                    if grant:
                        grants.append(grant)
        return source_acl(grants, everyone)

    def list_changes(self) -> Iterator[SourceDocument]:
        drive = self._drive_id()
        for item in self._items(drive):
            if "file" not in item or "deleted" in item:
                continue
            ext = Path(item["name"]).suffix.lower()
            if ext not in self.extensions or ext not in TYPES:
                continue
            acl = self._acl(drive, item["id"])
            if acl is None:
                log.warning("sharepoint: skipped %s, none of its permissions map to a grant", item["name"])
                continue
            content = self.fetch(f"{self.graph}/drives/{drive}/items/{item['id']}/content")
            yield document(self, f"sharepoint/{drive}/{item['id']}", Path(item["name"]).stem, content, TYPES[ext],
                           item.get("webUrl", ""), acl=acl, updated=item.get("lastModifiedDateTime"),
                           version=item.get("cTag") or item.get("eTag"))
