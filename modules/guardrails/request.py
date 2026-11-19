# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Request guardrails: per-agent rate limits and daily token quotas (in-process, or shared through Valkey or Redis),
and webhook signatures (Standard Webhooks, or GitHub's X-Hub-Signature-256)."""

import base64
import hashlib
import hmac
import math
import time
from collections.abc import Mapping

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
        """Raises `rate_limited` with an RFC 9110 Retry-After: seconds until the caller's window resets."""
        if self.item and not self.limiter.hit(self.item, "cx", agent):
            raise CXError("rate_limited", f"more than {self.item.amount} requests per minute",
                          self._retry_after(self.item, "cx", agent))
        if self.tokens and not self.limiter.test(self.tokens, "cx-tokens", agent):
            raise CXError("rate_limited", f"the daily quota of {self.tokens.amount} tokens is used up",
                          self._retry_after(self.tokens, "cx-tokens", agent))

    def _retry_after(self, item, *keys: str) -> dict[str, str]:
        reset, _ = self.limiter.get_window_stats(item, *keys)
        return {"Retry-After": str(max(1, math.ceil(reset - time.time())))}

    def spend(self, agent: str, tokens: int) -> None:
        if self.tokens and tokens:
            self.limiter.hit(self.tokens, "cx-tokens", agent, cost=tokens)

    def usage(self, agent: str) -> dict:
        if not self.tokens:
            return {"tokens_per_day": None}
        reset, remaining = self.limiter.get_window_stats(self.tokens, "cx-tokens", agent)
        return {"tokens_per_day": self.tokens.amount, "tokens_remaining": remaining, "resets_at": int(reset)}


WEBHOOK_TOLERANCE = 300  # seconds a Standard Webhooks timestamp may differ from now, against replays


def verify_webhook(secret: str | None, body: bytes, headers: Mapping[str, str], now: float | None = None) -> bool:
    """True when `body` is signed with `secret`, either as Standard Webhooks (`webhook-id`, `webhook-timestamp`,
    `webhook-signature: v1,<base64 HMAC-SHA256 of id.timestamp.body>`; a `whsec_` secret is base64) or GitHub style
    (`X-Hub-Signature-256: sha256=<hex HMAC-SHA256 of body>`). No secret means webhooks are off."""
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
