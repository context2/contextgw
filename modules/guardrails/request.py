# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Request guardrails: per-agent rate limits and daily token quotas, in-process or shared through Valkey or Redis."""

from limits import RateLimitItemPerDay, RateLimitItemPerMinute
from limits.storage import storage_from_string
from limits.strategies import FixedWindowRateLimiter

from cx.core.model import CXError


class RateLimiter:
    """Per agent: requests per minute, and returned tokens per day. `url` (valkey:// or redis://) shares the counts
    across replicas."""

    def __init__(self, per_minute: int = 0, url: str | None = None, tokens_per_day: int = 0):
        self.item = RateLimitItemPerMinute(per_minute) if per_minute else None
        self.tokens = RateLimitItemPerDay(tokens_per_day) if tokens_per_day else None
        backend = url.replace("valkey://", "redis://", 1) if url and (per_minute or tokens_per_day) else "memory://"
        self.limiter = FixedWindowRateLimiter(storage_from_string(backend))

    def check(self, agent: str) -> None:
        if self.item and not self.limiter.hit(self.item, "cx", agent):
            raise CXError("rate_limited", f"more than {self.item.amount} requests per minute")
        if self.tokens and not self.limiter.test(self.tokens, "cx-tokens", agent):
            raise CXError("rate_limited", f"the daily quota of {self.tokens.amount} tokens is used up")

    def spend(self, agent: str, tokens: int) -> None:
        if self.tokens and tokens:
            self.limiter.hit(self.tokens, "cx-tokens", agent, cost=tokens)

    def usage(self, agent: str) -> dict:
        if not self.tokens:
            return {"tokens_per_day": None}
        reset, remaining = self.limiter.get_window_stats(self.tokens, "cx-tokens", agent)
        return {"tokens_per_day": self.tokens.amount, "tokens_remaining": remaining, "resets_at": int(reset)}
