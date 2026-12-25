# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Cached reads: answers kept in Valkey (or this process) under per-topic versions that every write replaces."""
import hashlib
import json
import logging
import threading
import time
import uuid
from collections.abc import Callable, Iterable
from concurrent.futures import Future
from pathlib import Path

from cachetools import TTLCache

log = logging.getLogger("contextgw")

PREFIX = "contextgw:reads"
MAX_BYTES = 1 << 20  # a larger answer is computed each time, never kept
LOCAL_TTL = 5  # seconds an in-process answer lives: other replicas cannot tell this process about their writes
DOWN_FOR = 30  # seconds Valkey is skipped after a failure, so an outage slows reads but never fails them


def _token() -> str:
    """A version: random, so a version key Valkey evicted and made again never matches an answer kept before."""
    return uuid.uuid4().hex[:16]


def principal(p) -> str:
    """Everything a caller's view can depend on, hashed: who, for whom, organization, role, groups and scopes."""
    seen = [p.agent, p.user, p.org, p.role, p.kind, sorted(p.groups), sorted(p.scopes)]
    return hashlib.sha256(json.dumps(seen, default=str).encode()).hexdigest()[:32]


class LocalStore:
    """This process only; versions change at once, answers live a few seconds."""

    shared = False

    def __init__(self):
        self.lock = threading.Lock()
        self.versions: dict[str, str] = {}
        self.values: TTLCache = TTLCache(maxsize=2048, ttl=LOCAL_TTL)

    def fetch(self, topics: list[str], key: str) -> tuple[list[str], str | None]:
        with self.lock:
            until, text = self.values.get(key, (0.0, None))
            return [self.versions.setdefault(t, _token()) for t in topics], text if until > time.monotonic() else None

    def store(self, key: str, text: str, ttl: int) -> None:
        with self.lock:
            self.values[key] = (time.monotonic() + ttl, text)

    def bump(self, topics: Iterable[str]) -> None:
        with self.lock:
            for topic in topics:
                self.versions[topic] = _token()


class ValkeyStore:
    """Shared by every replica: one round trip reads the versions and the answer together."""

    shared = True

    def __init__(self, url: str, prefix: str):
        import redis

        self.prefix = prefix
        self.db = redis.Redis.from_url(url.replace("valkey://", "redis://", 1), socket_timeout=0.5,
                                       socket_connect_timeout=0.5)

    def fetch(self, topics: list[str], key: str) -> tuple[list[str], str | None]:
        found = self.db.mget(*[f"{self.prefix}:v:{t}" for t in topics], key)
        versions = [v.decode() if v else None for v in found[:-1]]
        for i, version in enumerate(versions):
            if version is None:  # never written, or evicted: start it, keeping one another replica set meanwhile
                fresh = _token()
                older = self.db.set(f"{self.prefix}:v:{topics[i]}", fresh, nx=True, get=True)
                versions[i] = older.decode() if older else fresh
        return versions, found[-1].decode() if found[-1] else None

    def store(self, key: str, text: str, ttl: int) -> None:
        self.db.set(key, text, ex=ttl)

    def bump(self, topics: Iterable[str]) -> None:
        pipe = self.db.pipeline(transaction=False)
        for topic in topics:
            pipe.set(f"{self.prefix}:v:{topic}", _token())
        pipe.execute()


class ReadCache:
    """`cached(topics, key, make, ttl)`: make's answer, reused until a write to any of the topics or the TTL."""

    def __init__(self, url: str | None = None, enabled: bool = False, ttls: dict | None = None, scope: str = ""):
        self.enabled = enabled
        self.prefix = f"{PREFIX}:{scope}"  # gateways sharing one Valkey never read each other's answers
        self.ttls = dict(ttls or {})  # name -> seconds, overriding what a call asks for; 0 turns that one off
        self.local = LocalStore()
        self.remote = ValkeyStore(url, self.prefix) if url else None
        self.down_until = 0.0
        self.lock = threading.Lock()
        self.flights: dict[str, Future] = {}

    def _store(self):
        return self.remote if self.remote and time.monotonic() >= self.down_until else self.local

    def _failed(self, what: str, e: Exception) -> None:
        log.warning("read cache %s failed (%s); reads are computed for a while", what, type(e).__name__)
        self.down_until = time.monotonic() + DOWN_FOR

    def bump(self, *topics: str) -> None:
        """A write changed these topics: every answer kept under them is stale now, on every replica."""
        self.local.bump(topics)
        if self.remote:
            try:
                self.remote.bump(topics)
            except Exception as e:
                self._failed("invalidation", e)

    def cached(self, topics: Iterable[str], key: tuple, make: Callable[[], dict], ttl: int):
        """`key` starts with the answer's name; add `principal(p)` when it depends on the caller. Errors are misses."""
        name = str(key[0])
        ttl = int(self.ttls.get(name, ttl))
        if not self.enabled or ttl <= 0:
            return make()
        topics = sorted(set(topics))
        store = self._store()
        digest = hashlib.sha256(json.dumps(key, default=str).encode()).hexdigest()
        where = f"{self.prefix}:a:{digest}"
        try:
            versions, raw = store.fetch(topics, where)
        except Exception as e:
            self._failed("read", e)
            return make()
        tag = ".".join(versions)
        if raw:
            try:
                kept = json.loads(raw)
                if kept["v"] == tag:
                    return kept["d"]
            except (ValueError, KeyError, TypeError):
                pass
        return self._fill(store, where, tag, make, ttl if store.shared else min(ttl, LOCAL_TTL))

    def _fill(self, store, where: str, tag: str, make: Callable[[], dict], ttl: int):
        """One caller computes a missing answer; identical requests arriving meanwhile wait for it."""
        flight = f"{where}:{tag}"
        with self.lock:
            waiting = self.flights.get(flight)
            if waiting is None:
                mine = self.flights[flight] = Future()
        if waiting is not None:
            return json.loads(waiting.result())
        try:
            value = make()
            text = json.dumps(value)
        except BaseException as e:
            mine.set_exception(e)
            raise
        finally:
            with self.lock:
                self.flights.pop(flight, None)
        mine.set_result(text)
        if len(text) <= MAX_BYTES:
            try:  # kept under the versions read before make() ran, so a write meanwhile leaves it unread
                store.store(where, json.dumps({"v": tag, "d": value}), ttl)
            except Exception as e:
                self._failed("write", e)
        return value


_files: dict[str, tuple[tuple[int, int], str]] = {}  # path -> (modification time and size, text)
_files_lock = threading.Lock()


def file_text(path: Path, fresh: bool = False) -> str | None:
    """A file's text, kept until its size or modification time moves; `fresh` reads it again. None when missing."""
    try:
        st = path.stat()
    except FileNotFoundError:
        return None
    stamp = (st.st_mtime_ns, st.st_size)
    held = None if fresh else _files.get(str(path))
    if held and held[0] == stamp:
        return held[1]
    text = path.read_text()
    with _files_lock:  # a write between the stat and the read leaves a stamp that the next stat no longer matches
        _files[str(path)] = (stamp, text)
    return text


def json_file(path: Path, fresh: bool = False) -> dict:
    """A JSON file of entries, parsed on every call so callers may change what they get; {} when missing."""
    text = file_text(path, fresh)
    return json.loads(text) if text is not None else {}


def forget_file(path: Path) -> None:
    """After a write here: the next read goes to the file, even when its time and size look unchanged."""
    with _files_lock:
        _files.pop(str(path), None)


def open_reads(url: str | None, enabled: bool = False, ttls: dict | None = None, scope: str = "") -> ReadCache:
    try:
        return ReadCache(url, enabled, ttls, scope)
    except ImportError:  # without the Valkey client, this process keeps the answers
        return ReadCache(None, enabled, ttls, scope)
