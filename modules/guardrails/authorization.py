# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Authorization guardrails: space policy (grants in values.yaml, or Open Policy Agent). Document ACLs are enforced
by the store on top, before any ranking. Every policy fails closed."""

import json
import urllib.request

from cachetools import TTLCache

from contextgw.core.config import Config
from contextgw.core.model import Principal
from contextgw.providers.resilience import Breaker, CircuitOpen


class GrantsPolicy:
    """Read and write grant lists from the spaces in values.yaml, read live, so a revoked grant applies at once."""

    def __init__(self, cfg: Config):
        self.cfg = cfg

    def allows(self, p: Principal, space_id: str, action: str) -> bool:
        space = self.cfg.spaces.get(space_id)
        if not space or not p.can(space.read):
            return False
        return action == "read" or (action == "write" and p.can(space.write))


class OpaPolicy:
    """Asks an Open Policy Agent decision endpoint. Only a literal `true` allows; an error, timeout or any other answer
    denies. Answers are cached briefly per principal and space; failures are not cached, so OPA recovers at once.
    After `threshold` failures in a row the circuit opens and requests are denied without waiting on OPA.

    Loaded with the gateway's configuration, the space grants are checked first and OPA can only narrow them; with no
    URL (the bundled OPA is not running) the grants decide alone."""

    def __init__(self, url: str | None = None, ttl: float = 30.0, timeout: float = 2.0, threshold: int = 3,
                 cooldown: float = 10.0, cfg: Config | None = None):
        self.grants = GrantsPolicy(cfg) if cfg else None
        self.url = url
        self.timeout = timeout
        self._cache: TTLCache = TTLCache(maxsize=10_000, ttl=ttl)
        self.breaker = Breaker(threshold, cooldown)  # while OPA is down, deny at once instead of waiting each time

    def allows(self, p: Principal, space_id: str, action: str) -> bool:
        if self.grants and not self.grants.allows(p, space_id, action):
            return False
        if not self.url:
            return self.grants is not None  # no OPA and no grants to fall back on: deny
        key = (p, space_id, action)
        if key in self._cache:
            return self._cache[key]
        body = {"input": {"agent": p.agent, "user": p.user, "groups": list(p.groups), "space": space_id,
                          "action": action}}
        space = self.grants.cfg.spaces.get(space_id) if self.grants else None
        if space and space.trust != "internal":
            body["input"]["trust"] = space.trust
        req = urllib.request.Request(self.url, json.dumps(body).encode(), {"Content-Type": "application/json"})
        try:
            self.breaker.check(self.url)
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                answer = json.loads(r.read())
        except CircuitOpen:
            return False
        except Exception:  # unreachable, timed out, HTTP error, not JSON: fail closed
            self.breaker.failure(self.url)
            return False
        self.breaker.success(self.url)
        allowed = self._cache[key] = isinstance(answer, dict) and answer.get("result") is True
        return allowed
