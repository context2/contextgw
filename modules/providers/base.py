# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""The connector SDK: content types, hashing, HTTP fetching and document building. A connector pulls documents from a
source system, each with an ACL: the source's own permissions where it has them, otherwise the connector's `acl`
option. Connectors other than local folders and uploads ship as marketplace modules and build on these helpers.

What `__all__` lists is a stable API for modules. Changing it incompatibly needs a new `requires_contextgw` range in
modules/marketplace.toml, and tests/test_services/test_sdk.py fails until the change is deliberate."""

import base64
import hashlib
import json
import time
from datetime import UTC, datetime
from pathlib import Path

from contextgw.core.model import SourceDocument
from contextgw.providers.resilience import public_url, request

__all__ = ["PUBLIC", "TYPES", "HttpConnector", "TokenConnector", "basic_auth", "document", "iso", "mapped_grants",
           "sha256", "source_acl", "title"]

PUBLIC = {"read": ["*"]}
TYPES = {".csv": "text/csv", ".md": "text/markdown", ".markdown": "text/markdown", ".txt": "text/plain",
         ".html": "text/html", ".htm": "text/html", ".pdf": "application/pdf",
         ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
         **dict.fromkeys((".py", ".go", ".js", ".ts", ".java", ".rs", ".bal", ".rb", ".cs"), "text/x-code")}


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def title(name: str) -> str:
    return Path(name).stem.replace("-", " ").replace("_", " ").title()


class HttpConnector:
    """Shared JSON/bytes fetching, with a timeout, bounded retries and the host's circuit breaker; tests replace
    `fetch`. Credentials live in each instance's own `headers`, sent only to its configured hosts: httpx drops
    Authorization on a redirect to another origin."""

    timeout = 30.0  # seconds per request
    attempts = 3  # tries per request, on connection errors, timeouts, 429 and 5xx

    def fetch(self, url: str) -> bytes:
        return request("GET", url, headers=getattr(self, "headers", None) or {}, timeout=self.timeout,
                       attempts=self.attempts, follow_redirects=True).content

    def fetch_json(self, url: str) -> dict:
        return json.loads(self.fetch(url))

    def post(self, url: str, **kwargs):
        """A POST with the same timeout, retries and breaker; `headers` default to the instance's own."""
        kwargs.setdefault("headers", getattr(self, "headers", None) or {})
        return request("POST", url, timeout=self.timeout, attempts=self.attempts, **kwargs)


def source_acl(grants, everyone: bool = False) -> dict | None:
    """The access list copied from a source: `*` when the source shares with everyone, else the grants that could be
    mapped. None means no permission could be mapped, and the connector must skip the document (fail closed) rather
    than fall back to the space's readers."""
    if everyone:
        return PUBLIC
    grants = sorted(set(grants))
    return {"read": grants} if grants else None


def basic_auth(user: str, secret: str) -> dict:
    """An HTTP Basic Authorization header."""
    return {"Authorization": "Basic " + base64.b64encode(f"{user}:{secret}".encode()).decode()}


def mapped_grants(mapping: dict, *keys) -> list[str]:
    """The grants `mapping` gives the first of `keys` it names: one grant or a list of them."""
    for key in keys:
        if key is not None and str(key) in mapping:
            found = mapping[str(key)]
            return [found] if isinstance(found, str) else list(found)
    return []


def document(connector, document_id: str, name: str, body: str | bytes, content_type: str, url: str,
             updated: str | None = None, version: str | None = None, acl: dict | None = None) -> SourceDocument:
    """A document from a connector. `acl` defaults to the connector's own option, then the space's readers. The hash
    covers `version` (or the content when there is none) and the access list, so a permission change re-indexes."""
    acl = acl or getattr(connector, "acl", None) or PUBLIC
    content = body.encode() if isinstance(body, str) else body
    return SourceDocument(
        document_id=document_id, title=name, content=content, content_type=content_type, acl=acl,
        metadata={"source": connector.name, "source_url": public_url(url),
                  **({"last_updated": updated} if updated else {})},
        content_hash=sha256((version.encode() if version else content) + json.dumps(acl).encode()))


class TokenConnector(HttpConnector):
    """An HTTP connector whose bearer token is fetched with `_token` on first use and renewed a minute before it
    expires. `base_headers` are sent with every request."""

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
