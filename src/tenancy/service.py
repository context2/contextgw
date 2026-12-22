# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Organizations, who reaches which and each plan's limits; plans and metering apply once a control plane connects."""
import logging
import re
import threading
import time
from collections import deque
from collections.abc import Callable
from dataclasses import fields
from datetime import UTC, datetime

from contextgw.core.config import (
    ORG_ID,
    ORG_STATUSES,
    TENANCY_COUNTERS,
    TENANCY_DAILY,
    TENANCY_FEATURES,
    TENANCY_LIMITS,
    Config,
)
from contextgw.core.model import ROOT, ContextgwError, Org, Principal, lineage
from contextgw.tenancy.meter import Meter
from contextgw.tenancy.store import open_keys

RATE = "requests_per_minute"


def counter_of(operation: str) -> str | None:
    """The usage counter an operation adds to, if it is one that is metered beyond the request count."""
    return next((name for name, ops in TENANCY_COUNTERS.items() if operation.startswith(ops)), None)


class Tenancy:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.keys = open_keys(cfg)
        self.lock = threading.RLock()
        self.declared = set(cfg.orgs)  # the organizations values.yaml names: the console cannot change them
        self.connection: dict = self.keys.load("CONTROL").get("connection") or {}
        self.meter = Meter(self.keys, cfg.control_meter_flush)
        self.minute: dict[str, deque] = {}
        self._tree: tuple[dict, dict[str, set[str]]] = ({}, {})
        known = {f.name for f in fields(Org)}
        for org_id, saved in self.keys.load("ORGS").items():
            if org_id in self.declared:
                continue
            try:
                self.cfg.orgs = {**self.cfg.orgs, org_id: Org(**{k: v for k, v in saved.items() if k in known})}
            except TypeError as e:
                logging.getLogger("contextgw").warning("saved organization %s not loaded: %s", org_id, e)
        chosen = self.keys.load("CONTROL").get("default_org", {}).get("org_id")
        if chosen in self.cfg.orgs and self.cfg.orgs[chosen].parent is None:
            self.cfg.default_org = chosen  # the one picked in the console wins over values.yaml
        for org_id in [o for o in self.cfg.orgs if lineage(self.cfg.orgs, o) is None]:
            logging.getLogger("contextgw").warning("organization %s has a missing or looping parent", org_id)

    # State

    @property
    def managed(self) -> bool:
        """Whether a control plane is connected: plans are enforced, usage is metered, a missing org claim is root."""
        return bool(self.connection.get("connected"))

    def connect(self, name: str, console_url: str | None) -> dict:
        self.connection = {"connected": True, "name": name, "console_url": console_url,
                           "since": datetime.now(UTC).isoformat(timespec="seconds")}
        self.keys.put("CONTROL", {"connection": self.connection})
        return self.connection

    def disconnect(self) -> dict:
        self.meter.flush()
        self.connection = {**self.connection, "connected": False}
        self.keys.put("CONTROL", {"connection": self.connection})
        return self.connection

    def set_default(self, org_id: str) -> None:
        """Where a token with no org claim, and a new space, belong from now on; a top-level organization."""
        org = self.cfg.orgs.get(org_id)
        if org is None or org.parent is not None or org.status != "active":
            raise ContextgwError("invalid_request", "the default is an active top-level organization")
        self.cfg.default_org = org_id
        self.keys.put("CONTROL", {"default_org": {"org_id": org_id}})

    # Hierarchy

    def org_of(self, p: Principal) -> str:
        return p.org or self.cfg.default_org

    def _children(self) -> dict[str, set[str]]:
        orgs = self.cfg.orgs
        if self._tree[0] is not orgs:
            tree: dict[str, set[str]] = {}
            for org in orgs.values():
                if org.parent is not None:
                    tree.setdefault(org.parent, set()).add(org.org_id)
            self._tree = (orgs, tree)
        return self._tree[1]

    def descendants(self, org_id: str) -> set[str]:
        tree, found, todo = self._children(), set(), [org_id]
        while todo:
            for child in tree.get(todo.pop(), ()):
                if child not in found:
                    found.add(child)
                    todo.append(child)
        return found

    def reach(self, p: Principal, admin: bool) -> frozenset[str] | None:
        """The organizations a caller may use: its own, and an admin's descendants; none means every one."""
        org = p.org
        if org is None:
            if admin and not self.managed:
                return None  # a plain install's admin, who names no organization, reaches them all
            org = self.cfg.default_org
        if lineage(self.cfg.orgs, org) is None:
            return frozenset()  # an organization this gateway does not have, or a broken chain: nothing, never more
        return frozenset({org, *self.descendants(org)}) if admin else frozenset({org})

    def plan_of(self, org_id: str) -> dict:
        """The organization's plan, else its nearest ancestor's."""
        for oid in lineage(self.cfg.orgs, org_id) or ():
            if self.cfg.orgs[oid].plan:
                return self.cfg.orgs[oid].plan
        return {}

    # Writing organizations

    def put(self, org: Org) -> Org:
        if not re.match(ORG_ID, org.org_id):
            raise ContextgwError("invalid_request", "an organization id is lower case letters, digits and hyphens")
        if org.status not in ORG_STATUSES:
            raise ContextgwError("invalid_request", f"status must be one of {', '.join(ORG_STATUSES)}")
        if org.org_id == ROOT and org.parent:
            raise ContextgwError("invalid_request", "the root organization has no parent")
        with self.lock:
            trial = {**self.cfg.orgs, org.org_id: org}
            if any(lineage(trial, o) is None for o in trial):
                raise ContextgwError("invalid_request", f"parent '{org.parent}' is missing, or the parents would loop")
            self.cfg.orgs = trial
            if org.org_id not in self.declared:
                self.keys.put("ORGS", {org.org_id: org.as_dict()})
        return org

    def remove(self, org_id: str, spaces: int) -> None:
        if org_id == ROOT or org_id == self.cfg.default_org:
            raise ContextgwError("invalid_request", "the root and the default organization cannot be deleted")
        with self.lock:
            if org_id not in self.cfg.orgs:
                raise ContextgwError("not_found", f"organization '{org_id}' not found")
            if org_id in self.declared:
                raise ContextgwError("invalid_request", "this organization is declared in values.yaml")
            if self.descendants(org_id):
                raise ContextgwError("invalid_request", "delete this organization's children first")
            if spaces:
                raise ContextgwError("invalid_request", "move or delete this organization's spaces first")
            self.cfg.orgs = {k: v for k, v in self.cfg.orgs.items() if k != org_id}
            self.keys.drop("ORGS", [org_id])

    # Admission and metering

    def admit(self, p: Principal, operation: str, rate: bool = True) -> None:
        """Refuse a call from a suspended organization; with a control plane, also one the plan does not allow."""
        org_id = self.org_of(p)
        org = self.cfg.orgs.get(org_id)
        if org is not None and org.status != "active":
            raise ContextgwError("org_suspended", f"organization '{org_id}' is suspended")
        if not self.managed or org is None:
            return
        plan = self.plan_of(org_id)
        label = plan.get("name") or plan.get("id") or "current"
        for feature, ops in TENANCY_FEATURES.items():
            if operation.startswith(ops) and (plan.get("features") or {}).get(feature) is False:
                raise ContextgwError("plan_required", f"the {label} plan does not include {feature}")
        limits = plan.get("limits") or {}
        if rate and (cap := limits.get(RATE)) is not None:
            self._per_minute(org_id, cap, label)
        counter = counter_of(operation)
        for limit, spent in TENANCY_DAILY.items():
            cap = limits.get(limit)
            applies = counter == spent or (spent == "context_tokens" and counter == "searches")
            if cap is not None and applies and self.meter.used(org_id, spent) >= cap:
                raise ContextgwError("quota_exceeded", f"the {label} plan allows {cap} {TENANCY_LIMITS[limit]}",
                                     {"Retry-After": str(_until_midnight())})

    def _per_minute(self, org_id: str, cap: int, label: str) -> None:
        window, now = self.minute.setdefault(org_id, deque()), time.monotonic()
        while window and now - window[0] > 60:
            window.popleft()
        if len(window) >= cap:
            raise ContextgwError("quota_exceeded", f"the {label} plan allows {cap} {TENANCY_LIMITS[RATE]}",
                                 {"Retry-After": str(max(1, int(60 - (now - window[0]))))})
        window.append(now)

    def within(self, p: Principal, limit: str, current: Callable[[], int]) -> None:
        """Refuse one more space, token or document than the plan allows; the count is made only when there is a cap."""
        if not self.managed:
            return
        plan = self.plan_of(self.org_of(p))
        cap = (plan.get("limits") or {}).get(limit)
        if cap is not None and current() >= cap:
            label = plan.get("name") or plan.get("id") or "current"
            raise ContextgwError("quota_exceeded", f"the {label} plan allows {cap} {TENANCY_LIMITS[limit]}")

    def connector(self, p: Principal, kind: str) -> None:
        """Refuse a connector type the plan does not list; `*`, or no list at all, allows every one."""
        if not self.managed:
            return
        plan = self.plan_of(self.org_of(p))
        allowed = (plan.get("features") or {}).get("connectors", "*")
        if allowed != "*" and kind not in allowed:
            raise ContextgwError("plan_required", f"the {plan.get('name') or plan.get('id') or 'current'} plan "
                                                  f"does not include the {kind} connector")

    def record(self, p: Principal, operation: str, out: dict | None, failed: bool) -> None:
        if not self.managed:
            return
        counts = {"requests": 1, "errors": int(failed)}
        if counter := counter_of(operation):
            counts[counter] = 1
        usage = (out or {}).get("usage")
        tokens = usage.get("tokens_returned", 0) if isinstance(usage, dict) else 0
        if isinstance(tokens, int) and tokens > 0 and counter == "searches":
            counts["context_tokens"] = tokens
        self.meter.add(self.org_of(p), **counts)

    def summary(self, p: Principal) -> dict:
        """What a caller may know of its own organization: its plan, limits and what today has used."""
        org_id = self.org_of(p)
        plan = self.plan_of(org_id)
        used = {c: self.meter.used(org_id, c) for c in ("requests", "searches", "context_tokens", "intelligence_calls")}
        return {"org_id": org_id, "status": getattr(self.cfg.orgs.get(org_id), "status", None),
                "plan": {k: plan.get(k) for k in ("id", "name", "limits", "features") if k in plan}, "used_today": used}


def _until_midnight() -> int:
    now = datetime.now(UTC)
    return max(1, int(86400 - (now.hour * 3600 + now.minute * 60 + now.second)))
