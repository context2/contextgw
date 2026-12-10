# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Provider resilience: timeouts, bounded retries with backoff, and a circuit breaker per host, so one failing
provider fails fast instead of stalling syncs and requests, and never affects providers on other hosts."""

import re
import threading
import time
import urllib.parse
from collections.abc import Callable

import httpx

from contextgw.providers import egress

RETRY_STATUS = {429, 500, 502, 503, 504}
MAX_WAIT = 10.0  # seconds; the longest single backoff, whatever Retry-After asks for
sleep = time.sleep  # tests replace it


class CircuitOpen(Exception):
    """A provider failed repeatedly; calls to it fail fast until its cooldown ends."""


class Breaker:
    """Per key (a host): after `threshold` consecutive failures the circuit opens and calls fail fast for `cooldown`
    seconds. Then one trial call is let through (half-open): success closes the circuit, failure opens it again."""

    def __init__(self, threshold: int = 5, cooldown: float = 30.0, clock: Callable[[], float] = time.monotonic):
        self.threshold = threshold
        self.cooldown = cooldown
        self.clock = clock
        self._failures: dict[str, int] = {}
        self._opened: dict[str, float] = {}
        self._lock = threading.Lock()

    def check(self, key: str) -> None:
        with self._lock:
            opened = self._opened.get(key)
            if opened is None:
                return
            if self.clock() - opened < self.cooldown:
                raise CircuitOpen(f"{key} is failing; retrying after a {self.cooldown:g}s cooldown")
            self._opened[key] = self.clock()  # half-open: this caller tries, the others keep failing fast

    def success(self, key: str) -> None:
        with self._lock:
            self._failures.pop(key, None)
            self._opened.pop(key, None)

    def failure(self, key: str) -> None:
        with self._lock:
            self._failures[key] = self._failures.get(key, 0) + 1
            if self._failures[key] >= self.threshold or key in self._opened:
                self._opened[key] = self.clock()

    def state(self, key: str) -> str:
        with self._lock:
            return "open" if key in self._opened else "closed"


BREAKER = Breaker()


def host(url: str) -> str:
    parts = urllib.parse.urlsplit(url)
    return f"{parts.scheme}://{parts.hostname}:{parts.port or ''}"


def _wait(attempt: int, backoff: float, response: httpx.Response | None) -> float:
    retry_after = response.headers.get("retry-after", "") if response is not None else ""
    wait = float(retry_after) if retry_after.replace(".", "", 1).isdigit() else backoff * 2 ** attempt
    return min(wait, MAX_WAIT)


# Pooled, thread-safe clients keep connections alive between calls; the second guards every redirect hop
_DIRECT = httpx.Client(limits=httpx.Limits(max_keepalive_connections=32, keepalive_expiry=30))
_FOLLOWING = httpx.Client(follow_redirects=True, event_hooks={"request": [lambda r: egress.check(str(r.url))]},
                          limits=httpx.Limits(max_keepalive_connections=32, keepalive_expiry=30))


def _send(method: str, url: str, timeout: float, kwargs: dict) -> httpx.Response:
    """One call; when redirects are followed, every hop passes the egress guard too."""
    options = {k: v for k, v in kwargs.items() if k != "follow_redirects"}
    client = _FOLLOWING if kwargs.get("follow_redirects") else _DIRECT
    return client.request(method, url, timeout=timeout, **options)


def request(method: str, url: str, *, attempts: int = 3, backoff: float = 0.5, timeout: float = 30.0,
            breaker: Breaker | None = None, **kwargs) -> httpx.Response:
    """An HTTP call with a timeout, up to `attempts` tries on connection errors, timeouts, 429 and 5xx (backing off,
    honouring Retry-After up to MAX_WAIT), and the host's circuit breaker. Other 4xx answers are not retried."""
    breaker = breaker or BREAKER
    key = host(url)
    egress.check(url)
    for attempt in range(attempts):
        breaker.check(key)
        response = None
        try:
            response = _send(method, url, timeout, kwargs)
        except httpx.TransportError:
            breaker.failure(key)
            if attempt == attempts - 1 or breaker.state(key) == "open":  # no retrying into an open circuit
                raise
        else:
            if response.status_code not in RETRY_STATUS:
                breaker.success(key)  # the provider answered; a 4xx is the caller's problem, not an outage
                return response.raise_for_status()
            breaker.failure(key)
            if attempt == attempts - 1 or breaker.state(key) == "open":
                return response.raise_for_status()
        sleep(_wait(attempt, backoff, response))
    raise AssertionError("unreachable")


SECRET_PARTS = {"key", "apikey", "token", "accesstoken", "secret", "password", "passwd", "pwd", "signature", "sig",
                "auth", "credential", "credentials", "code"}


def _secret(name: str) -> bool:
    """`api_key`, `access-token`, `X-Amz-Signature`, `sig` are; `author`, `keyword`, `page` are not."""
    return bool(set(re.split(r"[_\-.]", name.lower())) & SECRET_PARTS)


def public_url(url: str) -> str:
    """A URL safe to show callers: no user:password, and no query parameters that look like credentials."""
    parts = urllib.parse.urlsplit(url)
    if not parts.scheme or not parts.netloc:
        return url
    netloc = parts.hostname or ""
    netloc = f"[{netloc}]" if ":" in netloc else netloc
    netloc += f":{parts.port}" if parts.port else ""
    query = [(k, v) for k, v in urllib.parse.parse_qsl(parts.query, keep_blank_values=True)
             if not _secret(k)]
    return urllib.parse.urlunsplit((parts.scheme, netloc, parts.path, urllib.parse.urlencode(query), parts.fragment))
