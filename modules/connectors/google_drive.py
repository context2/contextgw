# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Google Drive folders and shared drives. Each file's own permissions become its access list."""

import json
import logging
import time
import urllib.parse
from collections.abc import Iterator
from pathlib import Path

import jwt

from contextgw.connectors.cloudfiles import READABLE
from contextgw.core.model import SourceDocument
from contextgw.providers.base import TYPES, TokenConnector, document, source_acl

log = logging.getLogger("contextgw")


def service_account_token(connector, account: dict, scope: str, subject: str | None) -> tuple[str, float]:
    """A Google access token for a service account, by a signed JWT assertion; `subject` is the user it acts as."""
    uri, now = account.get("token_uri", "https://oauth2.googleapis.com/token"), int(time.time())
    claims = {"iss": account["client_email"], "aud": uri, "iat": now, "exp": now + 3600, "scope": scope,
              **({"sub": subject} if subject is not None else {})}
    assertion = jwt.encode(claims, account["private_key"], algorithm="RS256",
                           headers={"kid": account.get("private_key_id", "")})
    found = connector.post(uri, headers={}, data={"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
                                                  "assertion": assertion}).json()
    return found["access_token"], float(found.get("expires_in", 3600))


class GoogleDriveConnector(TokenConnector):
    """Files in a Google Drive folder (and its subfolders) or a whole shared drive."""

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
        scope = "https://www.googleapis.com/auth/drive.readonly"
        return service_account_token(self, self.credentials, scope, self.subject or None)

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
            yield document(self, f"gdrive/{f['id']}", Path(f["name"]).stem or f["name"], self.fetch(url), content_type,
                           f.get("webViewLink", ""), acl=acl, updated=f.get("modifiedTime"),
                           version=f.get("version") or f.get("modifiedTime"))
