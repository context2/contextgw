# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""S3-compatible object storage: Amazon S3, Cloudflare R2, MinIO and Google Cloud Storage's XML API. Requests are
signed with AWS Signature Version 4, so no SDK is needed. Objects carry no usable permissions, so access comes from
`prefixes` (longest match first), then `acl`, then everyone who can read the space."""

import hashlib
import hmac
import json
import urllib.parse
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from xml.etree import ElementTree

from contextgw.core.model import SourceDocument
from contextgw.providers.base import PUBLIC, TYPES, HttpConnector, sha256, title
from contextgw.providers.resilience import request

UNSIGNED = "UNSIGNED-PAYLOAD"


def _quote(value: str, safe: str = "-_.~") -> str:
    return urllib.parse.quote(value, safe=safe)


def sign(method: str, url: str, region: str, access_key: str, secret_key: str, headers: dict | None = None,
         payload_hash: str = UNSIGNED, now: datetime | None = None, service: str = "s3") -> dict:
    """The headers that authenticate one request with AWS Signature Version 4."""
    now = now or datetime.now(UTC)
    stamp, day = now.strftime("%Y%m%dT%H%M%SZ"), now.strftime("%Y%m%d")
    parts = urllib.parse.urlsplit(url)
    query = sorted(urllib.parse.parse_qsl(parts.query, keep_blank_values=True))
    canonical_query = "&".join(f"{_quote(k)}={_quote(v)}" for k, v in query)
    signed = {k.lower(): str(v).strip() for k, v in (headers or {}).items()}
    signed |= {"host": parts.netloc, "x-amz-content-sha256": payload_hash, "x-amz-date": stamp}
    names = ";".join(sorted(signed))
    canonical = "\n".join([method, _quote(urllib.parse.unquote(parts.path or "/"), safe="-_.~/"), canonical_query,
                           "".join(f"{k}:{signed[k]}\n" for k in sorted(signed)), names, payload_hash])
    scope = f"{day}/{region}/{service}/aws4_request"
    to_sign = "\n".join(["AWS4-HMAC-SHA256", stamp, scope, hashlib.sha256(canonical.encode()).hexdigest()])
    key = f"AWS4{secret_key}".encode()
    for part in (day, region, service, "aws4_request"):
        key = hmac.new(key, part.encode(), hashlib.sha256).digest()
    signature = hmac.new(key, to_sign.encode(), hashlib.sha256).hexdigest()
    auth = f"AWS4-HMAC-SHA256 Credential={access_key}/{scope}, SignedHeaders={names}, Signature={signature}"
    return {**{k: v for k, v in signed.items() if k != "host"}, "Authorization": auth}


class S3Connector(HttpConnector):
    """Objects under a prefix of an S3-compatible bucket. `endpoint` selects another provider (R2, MinIO, GCS) and
    path-style addressing; without it, Amazon S3 is addressed by virtual host in `region`."""

    name = "s3"

    def __init__(self, bucket: str, access_key: str, secret_key: str, prefix: str = "", region: str = "us-east-1",
                 endpoint: str | None = None, session_token: str | None = None, prefixes: dict | None = None,
                 acl: dict | None = None, extensions: list[str] | None = None):
        self.bucket, self.prefix, self.region = bucket, prefix.lstrip("/"), region
        self.access_key, self.secret_key, self.session_token = access_key, secret_key, session_token
        self.base = f"{endpoint.rstrip('/')}/{bucket}" if endpoint else f"https://{bucket}.s3.{region}.amazonaws.com"
        self.prefixes = sorted((prefixes or {}).items(), key=lambda kv: -len(kv[0]))
        self.acl = acl
        self.extensions = {e.lower() for e in (extensions or [".md", ".txt", ".html", ".csv", ".pdf", ".docx"])}

    def fetch(self, url: str) -> bytes:
        extra = {"x-amz-security-token": self.session_token} if self.session_token else {}
        headers = sign("GET", url, self.region, self.access_key, self.secret_key, extra)
        return request("GET", url, headers=headers, timeout=self.timeout, attempts=self.attempts).content

    def _objects(self) -> Iterator[dict]:
        params = {"list-type": "2", "prefix": self.prefix}
        while True:
            query = urllib.parse.urlencode(params, quote_via=urllib.parse.quote)  # %20, as the signature encodes it
            root = ElementTree.fromstring(self.fetch(f"{self.base}/?{query}"))
            ns = root.tag.split("}", 1)[0] + "}" if root.tag.startswith("{") else ""
            for item in root.iter(f"{ns}Contents"):
                yield {child.tag.removeprefix(ns): child.text or "" for child in item}
            token = root.findtext(f"{ns}NextContinuationToken")
            if root.findtext(f"{ns}IsTruncated") != "true" or not token:
                return
            params["continuation-token"] = token

    def _acl(self, key: str) -> dict:
        return next((acl for prefix, acl in self.prefixes if key.startswith(prefix)), self.acl or PUBLIC)

    def list_changes(self) -> Iterator[SourceDocument]:
        for obj in self._objects():
            key = obj["Key"]
            ext = Path(key).suffix.lower()
            if key.endswith("/") or ext not in self.extensions or ext not in TYPES:
                continue
            acl = self._acl(key)
            content = self.fetch(f"{self.base}/{_quote(key, safe='-_.~/')}")
            updated = obj.get("LastModified", "").replace(".000Z", "Z") or None
            yield SourceDocument(
                document_id=f"s3/{self.bucket}/{Path(key).with_suffix('').as_posix()}", title=title(key),
                content=content, content_type=TYPES[ext], acl=acl,
                metadata={"source": self.name, "source_url": f"s3://{self.bucket}/{key}",
                          **({"last_updated": updated} if updated else {})},
                content_hash=sha256(f"{obj.get('ETag', '')}:{json.dumps(acl, sort_keys=True)}".encode()))
