# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Shared connector helpers: content types, hashing, and HTTP fetching. A connector pulls documents from a source
system, each with an ACL: the source's own permissions where it has them, otherwise the connector's `acl` option."""

import hashlib
import json
from datetime import UTC, datetime
from pathlib import Path

import httpx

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
    """Shared JSON/bytes fetching; tests replace `fetch`."""

    headers: dict[str, str] = {}

    def fetch(self, url: str) -> bytes:
        return httpx.get(url, headers=self.headers, timeout=30, follow_redirects=True).raise_for_status().content

    def fetch_json(self, url: str) -> dict:
        return json.loads(self.fetch(url))

