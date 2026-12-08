# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Document drives: SharePoint and OneDrive through Microsoft Graph, and Google Drive. Each file's own permissions
become its access list. A file whose permissions cannot be mapped to a grant is skipped, never made public."""

import json
import logging
import time
import urllib.parse
from collections.abc import Iterator
from pathlib import Path

import jwt

from cx.core.model import SourceDocument
from cx.providers.base import TYPES, HttpConnector, sha256, source_acl
from cx.providers.resilience import public_url

log = logging.getLogger("cx")

READABLE = {".md", ".txt", ".html", ".htm", ".csv", ".pdf", ".docx"}


class _TokenConnector(HttpConnector):
    """An HTTP connector whose bearer token is fetched on first use and renewed a minute before it expires."""

    token: str | None = None
    expires = 0.0

    def _token(self) -> tuple[str, float]:
        raise NotImplementedError

    def fetch(self, url: str) -> bytes:
        if not self.token or (self.expires and time.time() > self.expires - 60):
            self.token, lifetime = self._token()
            self.expires = time.time() + lifetime if lifetime else 0.0
        self.headers = {**getattr(self, "base_headers", {}), "Authorization": f"Bearer {self.token}"}
        return super().fetch(url)


def _document(connector, document_id: str, name: str, content: bytes, content_type: str, url: str, acl: dict,
              updated: str | None, version: str) -> SourceDocument:
    return SourceDocument(
        document_id=document_id, title=Path(name).stem or name, content=content, content_type=content_type, acl=acl,
        metadata={"source": connector.name, "source_url": public_url(url),
                  **({"last_updated": updated} if updated else {})},
        content_hash=sha256(f"{version}:{json.dumps(acl, sort_keys=True)}".encode()))


class SharePointConnector(_TokenConnector):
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
            yield _document(self, f"sharepoint/{drive}/{item['id']}", item["name"], content, TYPES[ext],
                            item.get("webUrl", ""), acl, item.get("lastModifiedDateTime"),
                            item.get("cTag") or item.get("eTag") or sha256(content))


class GoogleDriveConnector(_TokenConnector):
    """Files in a Google Drive folder (and its subfolders) or a whole shared drive. Docs, Sheets and Slides are
    exported as HTML, CSV and text."""

    name = "google-drive"
    API = "https://www.googleapis.com/drive/v3"
    FOLDER = "application/vnd.google-apps.folder"
    EXPORT = {"application/vnd.google-apps.document": ("text/html", "text/html"),
              "application/vnd.google-apps.spreadsheet": ("text/csv", "text/csv"),
              "application/vnd.google-apps.presentation": ("text/plain", "text/plain")}

    def __init__(self, folder: str | None = None, drive: str | None = None, credentials: str | dict | None = None,
                 subject: str | None = None, token: str | None = None, groups: dict | None = None,
                 domains: list[str] | None = None, links: bool = False, extensions: list[str] | None = None,
                 api: str | None = None):
        if bool(folder) == bool(drive):
            raise ValueError("google-drive needs exactly one of folder or drive")
        if not token and not credentials:
            raise ValueError("google-drive needs service account credentials or a token")
        self.folder, self.drive, self.subject = folder, drive, subject
        self.credentials = json.loads(credentials) if isinstance(credentials, str) else credentials
        self.groups = groups or {}  # group email -> group name
        self.domains, self.links = set(domains or []), links
        self.extensions = {e.lower() for e in (extensions or READABLE)}
        self.api = (api or self.API).rstrip("/")
        self.token = token
        self.headers = {}

    def _token(self) -> tuple[str, float]:
        account = self.credentials
        uri = account.get("token_uri", "https://oauth2.googleapis.com/token")
        now = int(time.time())
        claims = {"iss": account["client_email"], "aud": uri, "iat": now, "exp": now + 3600,
                  "scope": "https://www.googleapis.com/auth/drive.readonly",
                  **({"sub": self.subject} if self.subject else {})}
        assertion = jwt.encode(claims, account["private_key"], algorithm="RS256",
                               headers={"kid": account.get("private_key_id", "")})
        found = self.post(uri, headers={}, data={"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
                                                 "assertion": assertion}).json()
        return found["access_token"], float(found.get("expires_in", 3600))

    def _list(self, query: str) -> Iterator[dict]:
        params = {"q": query, "pageSize": 1000, "supportsAllDrives": "true", "includeItemsFromAllDrives": "true",
                  "fields": "nextPageToken,files(id,name,mimeType,modifiedTime,webViewLink,version)"}
        if self.drive:
            params |= {"corpora": "drive", "driveId": self.drive}
        while True:
            page = self.fetch_json(f"{self.api}/files?{urllib.parse.urlencode(params)}")
            yield from page.get("files", [])
            if not page.get("nextPageToken"):
                return
            params["pageToken"] = page["nextPageToken"]

    def _files(self) -> Iterator[dict]:
        if self.drive:
            yield from (f for f in self._list("trashed = false") if f["mimeType"] != self.FOLDER)
            return
        pending, seen = [self.folder], set()
        while pending:
            folder = pending.pop()
            if folder in seen:
                continue
            seen.add(folder)
            for f in self._list(f"'{folder}' in parents and trashed = false"):
                if f["mimeType"] == self.FOLDER:
                    pending.append(f["id"])
                else:
                    yield f

    def _acl(self, file_id: str) -> dict | None:
        fields = "permissions(type,emailAddress,domain,allowFileDiscovery,deleted)"
        found = self.fetch_json(f"{self.api}/files/{file_id}/permissions?supportsAllDrives=true&fields={fields}")
        grants, everyone = [], False
        for p in found.get("permissions", []):
            if p.get("deleted"):
                continue
            kind, email = p.get("type"), p.get("emailAddress")
            if kind == "user" and email:
                grants.append(f"user:{email}")
            elif kind == "group" and email:
                grants.append(f"group:{self.groups.get(email, email)}")
            elif kind == "anyone" or (kind == "domain" and (not self.domains or p.get("domain") in self.domains)):
                everyone = everyone or bool(p.get("allowFileDiscovery")) or self.links
        return source_acl(grants, everyone)

    def list_changes(self) -> Iterator[SourceDocument]:
        for f in self._files():
            mime = f["mimeType"]
            if mime in self.EXPORT:
                export, content_type = self.EXPORT[mime]
                url = f"{self.api}/files/{f['id']}/export?mimeType={urllib.parse.quote(export)}"
            else:
                ext = Path(f["name"]).suffix.lower()
                if ext not in self.extensions or ext not in TYPES:
                    continue
                content_type = TYPES[ext]
                url = f"{self.api}/files/{f['id']}?alt=media&supportsAllDrives=true"
            acl = self._acl(f["id"])
            if acl is None:
                log.warning("google-drive: skipped %s, none of its permissions map to a grant", f["name"])
                continue
            yield _document(self, f"gdrive/{f['id']}", f["name"], self.fetch(url), content_type,
                            f.get("webViewLink", ""), acl, f.get("modifiedTime"), f.get("version") or f["modifiedTime"])
