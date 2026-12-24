# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Request guardrails: per-agent rate limits and daily token quotas (in-process, or shared through Valkey or Redis)."""

import base64
import hashlib
import hmac
import math
import time
from collections.abc import Mapping
from contextlib import suppress

from limits import RateLimitItemPerDay, RateLimitItemPerMinute
from limits.storage import storage_from_string
from limits.strategies import FixedWindowRateLimiter, MovingWindowRateLimiter

from contextgw.core.model import ContextgwError
from contextgw.extensions import metrics

REQUESTS = RateLimitItemPerDay(10**12)  # never reached: a counter with a one-day window


class RateLimiter:
    """Per agent: requests per minute, and returned tokens per day."""

    def __init__(self, per_minute: int = 0, url: str | None = None, tokens_per_day: int = 0,
                 user_per_minute: int = 0, per_agent: dict[str, int] | None = None,
                 rate_per_agent: dict[str, int] | None = None, token_per_minute: int = 0):
        self.per_minute = per_minute
        self.token_per_minute = token_per_minute
        self.rate_per_agent = rate_per_agent if rate_per_agent is not None else {}
        self.user_item = RateLimitItemPerMinute(user_per_minute) if user_per_minute else None
        self.tokens_per_day = tokens_per_day
        self.per_agent = per_agent if per_agent is not None else {}  # read on each call, so a change applies at once
        backend = url.replace("valkey://", "redis://", 1) if url else "memory://"
        storage = storage_from_string(backend, socket_connect_timeout=1, socket_timeout=1)
        self.limiter = FixedWindowRateLimiter(storage)
        self.sliding = MovingWindowRateLimiter(storage)  # per minute, so a window edge allows no double burst

    def check(self, agent: str, user: str | None = None, token: str | None = None, rate: int | None = None) -> None:
        """Raises `rate_limited` with an RFC 9110 Retry-After: seconds until the caller's window resets."""
        with suppress(Exception):  # counting alone never fails a request
            self.limiter.hit(REQUESTS, "contextgw-requests", agent)
        if token and (per_token := rate or self.token_per_minute):
            item = RateLimitItemPerMinute(per_token)  # a leaked token is throttled without touching its agent
            if not self.sliding.hit(item, "contextgw-token", token):
                raise ContextgwError("rate_limited", f"more than {per_token} requests per minute for this token",
                                     self._retry_after(self.sliding, item, "contextgw-token", token))
        if self.user_item and user and not self.sliding.hit(self.user_item, "contextgw-user", user):
            raise ContextgwError("rate_limited", f"more than {self.user_item.amount} requests per minute for this user",
                          self._retry_after(self.sliding, self.user_item, "contextgw-user", user))
        rate = self.rate(agent)
        if rate and not self.sliding.hit(rate, "contextgw", agent):
            raise ContextgwError("rate_limited", f"more than {rate.amount} requests per minute",
                          self._retry_after(self.sliding, rate, "contextgw", agent))
        tokens = self.daily(agent)
        if tokens and not self.limiter.test(tokens, "contextgw-tokens", agent):
            raise ContextgwError("rate_limited", f"the daily quota of {tokens.amount} tokens is used up",
                          self._retry_after(self.limiter, tokens, "contextgw-tokens", agent))

    def rate(self, agent: str) -> RateLimitItemPerMinute | None:
        """The agent's requests per minute: its own, else everyone's; None when it has no limit."""
        amount = self.rate_per_agent.get(agent, self.per_minute)
        return RateLimitItemPerMinute(amount) if amount else None

    def daily(self, agent: str) -> RateLimitItemPerDay | None:
        """The agent's daily token quota: its own, else everyone's; None when it has no limit."""
        amount = self.per_agent.get(agent, self.tokens_per_day)
        return RateLimitItemPerDay(amount) if amount else None

    @staticmethod
    def _retry_after(limiter, item, *keys: str) -> dict[str, str]:
        reset, _ = limiter.get_window_stats(item, *keys)
        return {"Retry-After": str(max(1, math.ceil(reset - time.time())))}

    def spend(self, agent: str, tokens: int) -> None:
        metrics.tokens(tokens)
        if tokens and (daily := self.daily(agent)):
            self.limiter.hit(daily, "contextgw-tokens", agent, cost=tokens)

    def requests(self, agent: str) -> int | None:
        """Requests in the agent's current one-day window; None when the counter store cannot be reached."""
        with suppress(Exception):
            return REQUESTS.amount - self.limiter.get_window_stats(REQUESTS, "contextgw-requests", agent)[1]
        return None

    def usage(self, agent: str) -> dict:
        rate = self.rate(agent)
        counted = {"requests_today": self.requests(agent), "rate_per_minute": rate.amount if rate else None}
        tokens = self.daily(agent)
        if not tokens:
            return {**counted, "tokens_per_day": None}
        reset, remaining = self.limiter.get_window_stats(tokens, "contextgw-tokens", agent)
        return {**counted, "tokens_per_day": tokens.amount, "tokens_remaining": remaining, "resets_at": int(reset)}


WEBHOOK_TOLERANCE = 300  # seconds a Standard Webhooks timestamp may differ from now, against replays


def verify_webhook(secret: str | None, body: bytes, headers: Mapping[str, str], now: float | None = None) -> bool:
    """True when `body` is signed with `secret`, as Standard Webhooks or GitHub's `X-Hub-Signature-256`."""
    if not secret:
        return False
    h = {k.lower(): v for k, v in headers.items()}
    if "webhook-signature" in h:
        msg_id, stamp = h.get("webhook-id", ""), h.get("webhook-timestamp", "")
        if not msg_id or not stamp.isdigit() or abs((now or time.time()) - int(stamp)) > WEBHOOK_TOLERANCE:
            return False
        try:
            key = base64.b64decode(secret[6:]) if secret.startswith("whsec_") else secret.encode()
        except ValueError:
            return False
        expected = base64.b64encode(hmac.new(key, f"{msg_id}.{stamp}.".encode() + body, hashlib.sha256).digest())
        return any(sig.startswith("v1,") and hmac.compare_digest(sig[3:].encode(), expected)
                   for sig in h["webhook-signature"].split())
    expected = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, h.get("x-hub-signature-256", ""))
