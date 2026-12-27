# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Usage per organization per day: counts only, never content or queries; buffered, then written on an interval."""
import socket
import threading
import time
from collections import Counter
from datetime import UTC, datetime

DAY = "%Y-%m-%d"


HOURLY = ("requests", "searches", "context_tokens", "intelligence_calls")  # counted again per hour, as `name@HH`


def today() -> str:
    return datetime.now(UTC).strftime(DAY)


class Meter:
    """Counters kept by this replica, written as `org|day|node` so replicas never overwrite each other's counts."""

    def __init__(self, keys, flush_every: int):
        self.keys, self.flush_every, self.node = keys, flush_every, socket.gethostname()
        self.lock = threading.Lock()
        self.own: dict[tuple[str, str], Counter] = {}
        self.written: dict[tuple[str, str], Counter] = {}
        self.all: dict[tuple[str, str], Counter] = {}  # every replica's counts as of the last write
        self.last = time.monotonic()
        self.restored = False  # the saved counts are read on first use, so starting never waits for every day's rows

    def _refresh(self, restore: bool = False) -> None:
        total: dict[tuple[str, str], Counter] = {}
        for entry in self.keys.load("USAGE").values():
            key = (entry["org"], entry["day"])
            total.setdefault(key, Counter()).update(entry["counts"])
            if restore and entry.get("node") == self.node:  # a restart carries on from this replica's own counts
                self.own[key], self.written[key] = Counter(entry["counts"]), Counter(entry["counts"])
        self.all = total

    def _restore(self) -> None:
        """Once, under the lock: carry on from this replica's saved counts, and learn every replica's."""
        if not self.restored:
            self._refresh(restore=True)
            self.restored = True

    def preload(self) -> None:
        """Read the saved counts now, e.g. once the gateway serves, so no request waits for them."""
        with self.lock:
            self._restore()

    def add(self, org: str, **counts: int) -> None:
        with self.lock:
            self._restore()
            held = self.own.setdefault((org, today()), Counter())
            held.update({k: v for k, v in counts.items() if v})
            hour = datetime.now(UTC).strftime("%H")
            held.update({f"{k}@{hour}": v for k, v in counts.items() if v and k in HOURLY})
            if time.monotonic() - self.last >= self.flush_every:
                self._write()

    def used(self, org: str, counter: str) -> int:
        """Today's count: every replica as of the last write, plus what this one has not written yet."""
        key = (org, today())
        with self.lock:
            self._restore()
            pending = self.own.get(key, Counter())[counter] - self.written.get(key, Counter())[counter]
            return self.all.get(key, Counter())[counter] + pending

    def flush(self) -> None:
        with self.lock:
            self._restore()
            self._write()

    def _write(self) -> None:
        self.last = time.monotonic()
        now = datetime.now(UTC).isoformat(timespec="seconds")
        changed = {key: c for key, c in self.own.items() if c != self.written.get(key)}
        if changed:
            self.keys.put("USAGE", {f"{org}|{day}|{self.node}": {"org": org, "day": day, "node": self.node,
                                                                 "counts": dict(counts), "updated_at": now}
                                    for (org, day), counts in changed.items()})
            self.written.update({key: Counter(counts) for key, counts in changed.items()})
        self._refresh()

    def rows(self, since: str | None = None, org: str | None = None) -> list[dict]:
        """Daily totals across replicas, oldest first: safe to read again, a day's row only ever grows."""
        self.flush()
        rows = [{"org": o, "day": d, "counts": dict(c)} for (o, d), c in self.all.items()
                if (since is None or d >= since) and (org is None or o == org)]
        return sorted(rows, key=lambda r: (r["day"], r["org"]))
