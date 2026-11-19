# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Shared connector helpers: content types, hashing, and HTTP fetching. A connector pulls documents from a source
system, each with an ACL: the source's own permissions where it has them, otherwise the connector's `acl` option."""

import hashlib
import json
from datetime import UTC, datetime
from pathlib import Path

from cx.providers.resilience import request

PUBLIC = {"read": ["*"]}
TYPES = {".csv": "text/csv", ".md": "text/markdown", ".markdown": "text/markdown", ".txt": "text/plain",
         ".html": "text/html", ".htm": "text/html", ".pdf": "application/pdf",
         ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
         **{ext: "text/x-code" for ext in (".py", ".go", ".js", ".ts", ".java", ".rs", ".bal", ".rb", ".cs")}}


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

