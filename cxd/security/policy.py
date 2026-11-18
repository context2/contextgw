"""Space-level access policy. Document ACLs are always enforced by the store on top of this."""
from __future__ import annotations

import json
import time
import urllib.request

from cxd.core.config import Config
from cxd.core.model import Principal


class GrantsPolicy:
    """Read and write grant lists from the spaces in cx.yaml."""

    accepts_context = ("cfg",)

    def __init__(self, cfg: Config):
        self.cfg = cfg

    def allows(self, p: Principal, space_id: str, action: str) -> bool:
        space = self.cfg.spaces.get(space_id)
        if not space or not p.can(space.read):
            return False
        return action == "read" or p.can(space.write)


class OpaPolicy:
    """Asks an Open Policy Agent decision endpoint; answers are cached briefly per principal and space."""

    def __init__(self, url: str, ttl: float = 30.0, timeout: float = 2.0):
        self.url, self.ttl, self.timeout = url, ttl, timeout
        self._cache: dict[tuple, tuple[float, bool]] = {}

    def allows(self, p: Principal, space_id: str, action: str) -> bool:
        key = (p, space_id, action)
        hit = self._cache.get(key)
        if hit and hit[0] > time.monotonic():
            return hit[1]
        body = {"input": {"agent": p.agent, "user": p.user, "groups": list(p.groups), "space": space_id,
                          "action": action}}
        req = urllib.request.Request(self.url, json.dumps(body).encode(), {"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                allowed = json.loads(r.read()).get("result") is True
        except OSError:
            allowed = False  # fail closed
        self._cache[key] = (time.monotonic() + self.ttl, allowed)
        return allowed
