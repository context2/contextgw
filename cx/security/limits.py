"""Per-agent rate limiting: in-process by default, shared through Valkey or Redis when configured."""
from __future__ import annotations

import threading
import time

from cx.core.model import CXIError


class RateLimiter:
    """Fixed one-minute window per agent. `url` (valkey:// or redis://) shares counts across replicas."""

    def __init__(self, per_minute: int = 0, url: str | None = None):
        self.per_minute, self.lock, self.counts = per_minute, threading.Lock(), {}
        self.shared = None
        if per_minute and url:
            import redis

            self.shared = redis.Redis.from_url(url.replace("valkey://", "redis://", 1))

    def check(self, agent: str) -> None:
        if not self.per_minute:
            return
        window = int(time.time() // 60)
        key = f"cx:rate:{agent}:{window}"
        if self.shared:
            with self.shared.pipeline() as pipe:
                count = pipe.incr(key).expire(key, 120).execute()[0]
        else:
            with self.lock:
                self.counts = {k: v for k, v in self.counts.items() if k.endswith(f":{window}")}
                count = self.counts[key] = self.counts.get(key, 0) + 1
        if count > self.per_minute:
            raise CXIError("rate_limited", f"more than {self.per_minute} requests per minute")
