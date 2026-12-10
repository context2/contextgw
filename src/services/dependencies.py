# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""The services the gateway relies on, each timed with a light check every 15 seconds, for the console.

Only what is configured is checked: PostgreSQL and Qdrant always; Valkey, NATS, the blob bucket, a remote key set,
the language model, the marketplace and docling-serve when they are set. A check is one cheap round trip (a SELECT 1,
a PING, a small GET), never a write, with a short timeout, and checks run side by side so one slow service never
delays the rest. A failed check records why in plain words, never a secret: targets are host and port only."""

import logging
import os
import statistics
import threading
import time
from collections import deque
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import UTC, datetime
from urllib.parse import urlsplit

import httpx

log = logging.getLogger("contextgw")

INTERVAL = 15.0  # seconds between rounds of checks
KEEP = 40  # checks kept per service: ten minutes at the interval
TIMEOUT = 5.0  # seconds a check may take before it counts as down
RECENT = 3  # a service is slow when the median of its last few checks is over its limit


@dataclass
class Probe:
    id: str  # also picks the console's drawing: postgres, qdrant, valkey, nats, blob, idp, llm, marketplace, docling
    name: str
    kind: str
    target: str | None  # host:port or a bucket; never credentials
    check: Callable[[], None]  # returns when the service answered; raises when it did not
    slow_ms: float  # a typical answer is well under this
    history: deque = field(default_factory=lambda: deque(maxlen=KEEP))  # ms per check, None for a failure
    error: str | None = None
    checked_at: str | None = None


def target(url: str | None) -> str | None:
    """host:port from a URL or DSN, with any user and password left out."""
    if not url:
        return None
    parts = urlsplit(url if "://" in url else f"//{url}")
    return parts.hostname and (f"{parts.hostname}:{parts.port}" if parts.port else parts.hostname)


def _reason(e: Exception) -> str:
    """Why a check failed, in a few words: the kind of failure, never a message that might hold a secret."""
    if isinstance(e, httpx.HTTPStatusError):
        code = e.response.status_code
        return "refused the key" if code in (401, 403) else f"answered {code}"
    if isinstance(e, httpx.TimeoutException | TimeoutError):
        return f"no answer within {TIMEOUT:g} s"
    if isinstance(e, httpx.ConnectError | ConnectionError | OSError):
        return "cannot connect"
    return str(e) if isinstance(e, Unhealthy) else type(e).__name__


class Unhealthy(Exception):
    """A service answered, but not well; the message is shown as is."""


class Dependencies:
    def __init__(self):
        self.probes: dict[str, Probe] = {}
        self.lock = threading.Lock()
        self.checked_at: str | None = None

    def add(self, probe: Probe) -> None:
        with self.lock:
            self.probes[probe.id] = probe

    def _run(self, probe: Probe) -> None:
        start = time.perf_counter()
        try:
            probe.check()
        except Exception as e:  # any failure is the service's state, not the gateway's
            ms, error = None, _reason(e)
        else:
            ms, error = round((time.perf_counter() - start) * 1000, 1), None
        with self.lock:
            probe.history.append(ms)
            probe.error = error
            probe.checked_at = _now()

    def check(self) -> None:
        """One round: every service at once, each bounded by its own timeout."""
        probes = list(self.probes.values())
        if probes:
            with ThreadPoolExecutor(max_workers=len(probes), thread_name_prefix="dependency-check") as pool:
                list(pool.map(self._run, probes))
        self.checked_at = _now()

    def snapshot(self) -> dict:
        with self.lock:
            return {"interval": INTERVAL, "checked_at": self.checked_at,
                    "dependencies": [_view(p) for p in self.probes.values()]}


def _view(p: Probe) -> dict:
    answered = [ms for ms in p.history if ms is not None]
    last = p.history[-1] if p.history else None
    if not p.history:
        status = "checking"
    elif last is None:
        status = "down"
    elif statistics.median([ms for ms in list(p.history)[-RECENT:] if ms is not None]) > p.slow_ms:
        status = "slow"
    else:
        status = "ok"
    if len(answered) >= 2:
        p95 = round(statistics.quantiles(answered, n=20)[-1], 1)
    else:
        p95 = answered[0] if answered else None
    return {"id": p.id, "name": p.name, "kind": p.kind, "target": p.target, "status": status, "ms": last, "p95": p95,
            "error": p.error, "slow_ms": p.slow_ms, "checked_at": p.checked_at, "history": list(p.history)}


def _now() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _get(url: str, headers: dict | None = None, ok: Callable[[int], bool] | None = None) -> None:
    """A small GET with no retries, so the time is one honest round trip; every redirect hop passes the egress guard."""
    from contextgw.providers import resilience

    response = resilience._send("GET", url, TIMEOUT, {"headers": headers or {}, "follow_redirects": True})
    if ok is None:
        response.raise_for_status()
    elif not ok(response.status_code):
        raise httpx.HTTPStatusError("unexpected", request=response.request, response=response)


def register(deps: Dependencies, ctx) -> None:
    """Add a probe for each service this gateway is configured to use."""
    cfg, store = ctx.cfg, ctx.store
    components = getattr(store, "components", {})

    def state(name: str) -> Callable[[], None]:
        def check() -> None:
            if components[name]() != "ok":
                raise Unhealthy("unavailable")
        return check

    if "postgres" in components:
        deps.add(Probe("postgres", "PostgreSQL", "Database", target(cfg.dsn), state("postgres"), 50))
    if "qdrant" in components:
        deps.add(Probe("qdrant", "Qdrant", "Vector store", target(cfg.qdrant_url), state("qdrant"), 100))

    valkey = cfg.cache_store or cfg.rate_store
    if valkey:
        try:
            import redis
        except ImportError:
            redis = None
        if redis:
            client = redis.Redis.from_url(valkey.replace("valkey://", "redis://", 1), socket_timeout=TIMEOUT,
                                          socket_connect_timeout=TIMEOUT)
            deps.add(Probe("valkey", "Valkey", "Cache and limits", target(valkey), lambda: client.ping() or None, 25))

    if os.environ.get("BLOB_URL") and os.environ.get("BLOB_ACCESS_KEY") and os.environ.get("BLOB_SECRET_KEY"):
        from contextgw.providers.blob import Bucket

        bucket = Bucket(os.environ["BLOB_URL"], os.environ["BLOB_ACCESS_KEY"], os.environ["BLOB_SECRET_KEY"],
                        os.environ.get("BLOB_REGION"))
        bucket.http.timeout = httpx.Timeout(TIMEOUT)
        deps.add(Probe("blob", "Blob", "Bucket", bucket.bucket, bucket.ping, 500))

    provider = cfg.identity_provider if cfg.identity_provider and cfg.identity_provider.get("issuer") else None
    issuer, jwks = (provider["issuer"], provider.get("jwks", "auto")) if provider else (cfg.issuer, cfg.jwks)
    if jwks in (None, "auto") or "://" in (jwks or ""):  # the remote key set: the IdP's, else the gateway's own
        def keys() -> None:
            from contextgw.guardrails.identity import discover

            _get(discover(issuer) if jwks in (None, "auto") else jwks)
        deps.add(Probe("idp", "Identity", "Key set", target(jwks if jwks not in (None, "auto") else issuer), keys, 800))

    if cfg.llm_upstream:
        def llm() -> None:  # any answer but a refused key or a server error means the provider is there
            auth = {"Authorization": f"Bearer {cfg.llm_api_key}"} if cfg.llm_api_key else {}
            _get(f"{cfg.llm_upstream.rstrip('/')}/models", auth, ok=lambda code: code < 500 and code not in (401, 403))
        deps.add(Probe("llm", "LLM", "Language model", target(cfg.llm_upstream), llm, 1500))

    if cfg.console_marketplace and "://" in cfg.console_marketplace:
        index = f"{cfg.console_marketplace.rstrip('/')}/index.json"
        deps.add(Probe("marketplace", "Marketplace", "Module index", target(cfg.console_marketplace),
                       lambda: _get(index), 800))

    docling = next((spec.get("url") for spec in cfg.parsers.values()
                    if isinstance(spec, dict) and spec.get("type") == "docling-serve" and spec.get("url")), None)
    if docling:
        deps.add(Probe("docling", "Docling", "Document parsing", target(docling),
                       lambda: _get(f"{docling.rstrip('/')}/health"), 800))
