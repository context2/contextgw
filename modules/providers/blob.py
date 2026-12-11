# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""The data directory kept in an S3-compatible bucket (Amazon S3, Cloudflare R2, MinIO, Google Cloud Storage).

BLOB_URL names the bucket as `https://<endpoint>/<bucket>`, with BLOB_ACCESS_KEY and BLOB_SECRET_KEY. In the bucket,
`contextgw/data/` holds the data directory and `contextgw/modules/` the modules installed from the console. Model caches
stay local: they download again. `pull` copies the bucket into the data directory before the gateway starts; `watch`
copies each change back every few seconds, and once more when it is stopped.

    python -m contextgw.providers.blob pull | watch"""

import hashlib
import hmac
import os
import re
import signal
import sys
import time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import quote, urlsplit

import httpx

ROOT = "contextgw"
SKIP = ("cache",)  # under the data directory: downloads that come back by themselves
INTERVAL = 5.0
WORKERS = 16  # parallel downloads in `pull`: a module install is thousands of small files
ATTEMPTS = 5  # per request: one stalled read among thousands must not stop the gateway starting
NS = "{http://s3.amazonaws.com/doc/2006-03-01/}"


class Bucket:
    def __init__(self, url: str, access_key: str, secret_key: str, region: str | None = None):
        parts = urlsplit(url.rstrip("/"))
        self.endpoint = f"{parts.scheme}://{parts.netloc}"
        self.host, self.bucket = parts.netloc, parts.path.strip("/")
        if not self.bucket or "/" in self.bucket:
            raise ValueError("BLOB_URL must be https://<endpoint>/<bucket>")
        aws = re.match(r"s3[.-]([a-z0-9-]+)\.amazonaws\.com$", self.host)
        self.region = region or (aws.group(1) if aws else "auto")
        self.access_key, self.secret_key = access_key, secret_key
        self.http = httpx.Client(timeout=60)

    def _send(self, method: str, key: str = "", query: dict | None = None, body: bytes = b"") -> httpx.Response:
        path = quote(f"/{self.bucket}/{key}" if key else f"/{self.bucket}", safe="/~")
        query = canonical(query or {})
        for attempt in range(ATTEMPTS):
            headers = sign(method, self.host, path, query, body, self.access_key, self.secret_key, self.region)
            try:
                response = self.http.request(method, self.endpoint + path + (f"?{query}" if query else ""),
                                             content=body, headers=headers)
                response.raise_for_status()
                return response
            except httpx.HTTPError as e:  # S3 GET, PUT and DELETE are idempotent, so a retry is safe
                status = e.response.status_code if isinstance(e, httpx.HTTPStatusError) else None
                if (status is not None and status < 500 and status != 429) or attempt == ATTEMPTS - 1:
                    raise
                print(f"blob: {method} {key or self.bucket}: {type(e).__name__}, retrying", file=sys.stderr, flush=True)
                time.sleep(2 ** attempt)
        raise AssertionError("unreachable")

    def list(self, prefix: str) -> dict[str, int]:
        """Key -> size for every object under `prefix`."""
        found, token = {}, None
        while True:
            query = {"list-type": "2", "prefix": prefix} | ({"continuation-token": token} if token else {})
            tree = ET.fromstring(self._send("GET", query=query).content)
            for item in tree.iter(f"{NS}Contents"):
                found[item.findtext(f"{NS}Key")] = int(item.findtext(f"{NS}Size") or 0)
            token = tree.findtext(f"{NS}NextContinuationToken")
            if tree.findtext(f"{NS}IsTruncated") != "true" or not token:
                return found

    def ping(self) -> None:
        """One small signed list, to see the bucket answers with these keys."""
        self._send("GET", query={"list-type": "2", "max-keys": "1"})

    def get(self, key: str) -> bytes:
        return self._send("GET", key).content

    def put(self, key: str, body: bytes) -> None:
        self._send("PUT", key, body=body)

    def delete(self, key: str) -> None:
        self._send("DELETE", key)


def canonical(query: dict) -> str:
    return "&".join(f"{quote(k, safe='-_.~')}={quote(str(v), safe='-_.~')}" for k, v in sorted(query.items()))


def sign(method: str, host: str, path: str, query: str, body: bytes, access_key: str, secret_key: str,
         region: str, now: datetime | None = None, headers: dict | None = None) -> dict:
    """AWS Signature Version 4 headers for one S3 request; `path` and `query` already encoded."""
    stamp = (now or datetime.now(UTC)).strftime("%Y%m%dT%H%M%SZ")
    day = stamp[:8]
    payload = hashlib.sha256(body).hexdigest()
    signed = {k.lower(): v.strip() for k, v in (headers or {}).items()}
    signed |= {"host": host, "x-amz-content-sha256": payload, "x-amz-date": stamp}
    names = ";".join(sorted(signed))
    request = "\n".join([method, path, query, *(f"{k}:{signed[k]}" for k in sorted(signed)), "", names,
                         payload])
    scope = f"{day}/{region}/s3/aws4_request"
    to_sign = "\n".join(["AWS4-HMAC-SHA256", stamp, scope, hashlib.sha256(request.encode()).hexdigest()])
    key = f"AWS4{secret_key}".encode()
    for part in (day, region, "s3", "aws4_request"):
        key = hmac.new(key, part.encode(), hashlib.sha256).digest()
    signature = hmac.new(key, to_sign.encode(), hashlib.sha256).hexdigest()
    authorization = f"AWS4-HMAC-SHA256 Credential={access_key}/{scope}, SignedHeaders={names}, Signature={signature}"
    return {**(headers or {}), "x-amz-content-sha256": payload, "x-amz-date": stamp, "Authorization": authorization}


class Mirror:
    """The data directory and its copy in the bucket: `data/python` (the modules) to `contextgw/modules/`, everything
    else but caches to `contextgw/data/`."""

    def __init__(self, bucket: Bucket, data: Path):
        self.bucket, self.data = bucket, data
        self.modules = data / "python"
        self.seen: dict[Path, tuple[int, int]] = {}  # file -> (size, mtime) as last copied either way

    def key(self, file: Path) -> str | None:
        if file.is_relative_to(self.modules):
            return f"{ROOT}/modules/{file.relative_to(self.modules).as_posix()}"
        relative = file.relative_to(self.data)
        return None if relative.parts[0] in SKIP else f"{ROOT}/data/{relative.as_posix()}"

    def path(self, key: str) -> Path:
        kind, _, rest = key.removeprefix(f"{ROOT}/").partition("/")
        return (self.modules if kind == "modules" else self.data) / rest

    def files(self) -> dict[Path, tuple[int, int]]:
        found = {}
        for file in self.data.rglob("*"):
            if file.is_file() and not file.is_symlink() and self.key(file):
                stat = file.stat()
                found[file] = (stat.st_size, stat.st_mtime_ns)
        return found

    def pull(self) -> int:
        """Copy every object into the data directory, several at a time. Returns the number of files copied."""
        keys = [k for k in self.bucket.list(f"{ROOT}/") if not k.endswith("/")]
        print(f"blob: copying {len(keys)} files from {self.bucket.bucket}/{ROOT}/", file=sys.stderr, flush=True)

        def fetch(key: str) -> None:
            file = self.path(key)
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(self.bucket.get(key))
            if file.is_relative_to(self.modules / "bin"):
                file.chmod(0o755)

        with ThreadPoolExecutor(WORKERS) as pool:
            for done, _ in enumerate(pool.map(fetch, keys), 1):
                if done % 500 == 0:
                    print(f"blob: {done}/{len(keys)} files copied", file=sys.stderr, flush=True)
        self.seen = self.files()
        return len(keys)

    def push(self) -> int:
        """Copy what changed since the last copy into the bucket, and remove what was deleted. Returns the changes."""
        now = self.files()
        changed = [f for f, state in now.items() if self.seen.get(f) != state]
        gone = [f for f in self.seen if f not in now]
        for file in changed:
            self.bucket.put(self.key(file), file.read_bytes())
        for file in gone:
            self.bucket.delete(self.key(file))
        self.seen = now
        return len(changed) + len(gone)


def configured() -> Mirror:
    bucket = Bucket(os.environ["BLOB_URL"], os.environ["BLOB_ACCESS_KEY"], os.environ["BLOB_SECRET_KEY"],
                    os.environ.get("BLOB_REGION"))
    return Mirror(bucket, Path(os.environ.get("DATA_DIR") or ".contextgw"))


def watch(mirror: Mirror, interval: float = INTERVAL) -> None:
    stopping = []
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: stopping.append(True))
    while not stopping:
        time.sleep(interval)
        try:
            mirror.push()
        except (httpx.HTTPError, OSError) as e:  # the next round tries again
            print(f"blob: copy to the bucket failed: {type(e).__name__}", file=sys.stderr)
    mirror.push()


if __name__ == "__main__":
    mirror = configured()
    if sys.argv[1:] == ["pull"]:
        mirror.data.mkdir(parents=True, exist_ok=True)
        print(f"blob: {mirror.pull()} files from {mirror.bucket.bucket}/{ROOT}/")
    elif sys.argv[1:] == ["watch"]:
        mirror.seen = mirror.files()
        watch(mirror)
    else:
        raise SystemExit("usage: python -m contextgw.providers.blob pull|watch")
