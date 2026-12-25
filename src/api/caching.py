# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Conditional GETs for the API: an ETag on each JSON answer, and 304 Not Modified when the caller already holds it."""
import hashlib
import re

from starlette.datastructures import Headers, MutableHeaders

MAX_BYTES = 4 << 20  # larger answers pass through as they are
VARY = "Authorization, Cookie, X-CX-Org"  # who asks, and in which organization, changes the answer
REQUEST_ID = re.compile(rb'"request_id":\s*"[^"]*"')  # new on every call, so left out of the tag


def etag(body: bytes) -> str:
    return 'W/"' + hashlib.sha256(REQUEST_ID.sub(b"", body)).hexdigest()[:32] + '"'


def matches(header: str | None, tag: str) -> bool:
    """RFC 9110 If-None-Match with weak comparison."""
    if not header:
        return False
    return header.strip() == "*" or tag.removeprefix("W/") in {t.strip().removeprefix("W/") for t in header.split(",")}


class ConditionalGet:
    """JSON GETs carry an ETag and `private, no-cache`: revalidated each time, so writes show at once; repeats 304."""

    def __init__(self, app, prefix: str = "/cx/v1/"):
        self.app, self.prefix = app, prefix

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] != "GET" or not scope["path"].startswith(self.prefix):
            return await self.app(scope, receive, send)
        asked = Headers(scope=scope).get("if-none-match")
        start: dict | None = None
        chunks: list[bytes] = []
        size = 0

        async def wrapped(message):
            nonlocal start, size
            if message["type"] == "http.response.start":
                headers = Headers(raw=message["headers"])
                if (message["status"] == 200 and headers.get("content-type", "").startswith("application/json")
                        and "cache-control" not in headers):
                    start = message  # held until the whole body is here
                    return
                return await send(message)
            if start is None:
                return await send(message)
            chunks.append(message.get("body", b""))
            size += len(chunks[-1])
            if size > MAX_BYTES:  # too large to hold: what is held goes out as it is, and the rest follows
                held, start = start, None
                await send(held)
                return await send({**message, "body": b"".join(chunks)})
            if message.get("more_body"):
                return
            body, held, start = b"".join(chunks), start, None
            tag = etag(body)
            headers = MutableHeaders(scope=held)
            headers["etag"] = tag
            headers["cache-control"] = "private, no-cache"
            headers.add_vary_header(VARY)
            if matches(asked, tag):
                for name in ("content-length", "content-type"):
                    del headers[name]
                await send({**held, "status": 304})
                return await send({"type": "http.response.body", "body": b""})
            await send(held)
            await send({"type": "http.response.body", "body": body})

        await self.app(scope, receive, wrapped)
