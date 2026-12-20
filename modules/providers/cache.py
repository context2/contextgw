# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The search result cache: in Valkey when a URL is given, shared by every replica, else in this process."""
import copy
import hashlib
import json
import logging
import threading

from cachetools import TTLCache

from contextgw.extensions import metrics, telemetry

log = logging.getLogger("contextgw")
GENERATION = "contextgw:cache:generation"


class LocalCache:
    def __init__(self, ttl: int):
        self.entries = TTLCache(maxsize=1024, ttl=ttl)
        self.lock = threading.Lock()
        self.cleared = 0
        self.scoped: dict[str, int] = {}

    def generation(self, scope: str = "") -> str:
        """Taken before a search reads the store; its result is only kept if no write cleared the cache since."""
        return f"{self.cleared}.{self.scoped.get(scope, 0)}"

    def get(self, key: str, generation: str) -> dict | None:
        with self.lock:
            found = self.entries.get(key)
        metrics.cache(found is not None)
        return copy.deepcopy(found)

    def set(self, key: str, value: dict, generation: str) -> None:
        with self.lock:
            if generation == self.generation(key.partition("\0")[0]):  # else a write landed meanwhile
                self.entries[key] = copy.deepcopy(value)

    def clear(self, scope: str | None = None) -> None:
        """Everything, or only the entries of one scope (one memory owner)."""
        with self.lock:
            if scope is None:
                self.cleared += 1
                self.entries.clear()
                return
            self.scoped[scope] = self.scoped.get(scope, 0) + 1
            for key in [k for k in self.entries if k.startswith(f"{scope}\0")]:
                del self.entries[key]


class ValkeyCache:
    """Errors from Valkey count as a miss, so an outage slows searches down but never fails them."""

    def __init__(self, url: str, ttl: int):
        import redis

        self.db = redis.Redis.from_url(url.replace("valkey://", "redis://", 1), socket_timeout=1)
        self.ttl = ttl

    def generation(self, scope: str = "") -> str:
        """Taken before a search reads the store; a result written under it is never read once a write bumps it."""
        try:
            counts = self.db.mget(GENERATION, f"{GENERATION}:{scope}")
            return ".".join((count or b"0").decode() for count in counts)
        except Exception as e:
            log.warning("result cache unavailable: %s", type(e).__name__)
            return "unavailable"

    @staticmethod
    def _key(key: str, generation: str) -> str:
        return f"contextgw:cache:{generation}:{hashlib.sha256(key.encode()).hexdigest()}"

    def get(self, key: str, generation: str) -> dict | None:
        if generation == "unavailable":
            return None
        try:
            with telemetry.span("contextgw.cache.get") as span:
                found = self.db.get(self._key(key, generation))
                span.set_attribute("hit", found is not None)
        except Exception as e:
            log.warning("result cache unavailable: %s", type(e).__name__)
            return None
        metrics.cache(bool(found))
        return json.loads(found) if found else None

    def set(self, key: str, value: dict, generation: str) -> None:
        if generation == "unavailable":
            return
        try:
            self.db.set(self._key(key, generation), json.dumps(value), ex=self.ttl)
        except Exception as e:
            log.warning("result cache unavailable: %s", type(e).__name__)

    def clear(self, scope: str | None = None) -> None:
        try:
            self.db.incr(GENERATION if scope is None else f"{GENERATION}:{scope}")
        except Exception as e:
            log.warning("result cache not cleared: %s", type(e).__name__)


def open_cache(url: str | None, ttl: int) -> LocalCache | ValkeyCache | None:
    if not ttl:
        return None
    return ValkeyCache(url, ttl) if url else LocalCache(ttl)


def memoize(cache: LocalCache | ValkeyCache | None, key: str, make, scope: str = "") -> dict:
    """`make()`'s result, kept under `key` unless a write cleared the cache (or its scope) while it ran."""
    if not cache:
        return make()
    key, generation = f"{scope}\0{key}", cache.generation(scope)
    if (found := cache.get(key, generation)) is None:
        found = make()
        cache.set(key, found, generation)
    return found
