# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Retention: remove audit lines and memories that have outlived their age, on a schedule or when asked."""
import asyncio
import logging
from datetime import UTC, datetime, timedelta

from contextgw.core.config import Config
from contextgw.core.model import Principal, request_id
from contextgw.guardrails import audit

log = logging.getLogger("contextgw")
FIRST_SWEEP = 60  # seconds after start, so a gateway redeployed more often than the interval still sweeps


def audit_keep(cfg: Config, now: datetime):
    """Whether to keep an audit record: unless every space it touched has let it age out, the longest keep wins."""
    def days(space_id: str) -> float:
        space = cfg.spaces.get(space_id)
        return cfg.audit_retention_days if space is None or space.audit_retention_days is None \
            else space.audit_retention_days

    def keep(record: dict) -> bool:
        touched = [days(s) for s in record.get("spaces") or ()] or [cfg.audit_retention_days]
        longest = 0 if 0 in touched else max(touched)  # 0 keeps for ever
        try:
            return not longest or datetime.fromisoformat(record["ts"]) >= now - timedelta(days=longest)
        except (KeyError, ValueError, TypeError):
            return True  # a record whose age is unknown is never the one to lose
    return keep


def sweep(ctx, dry_run: bool = False, now: datetime | None = None) -> dict:
    """Remove the audit lines and memories past their age; how many of each. A real sweep leaves its own audit line."""
    cfg, now = ctx.cfg, now or datetime.now(UTC)
    removed = {"audit": 0, "memories": 0}
    if cfg.audit_retention_days or any(s.audit_retention_days for s in cfg.spaces.values()):
        with ctx._lock:  # the lock every audit append takes, so none lands between the read and the replace
            removed["audit"] = audit.prune(cfg.audit, audit_keep(cfg, now), dry_run)
    if cfg.memory_ttl_days:
        removed["memories"] = ctx.memories.sweep(now, dry_run)
    if any(removed.values()) and not dry_run:
        ctx._audit(request_id(), Principal("retention"), "retention.sweep", [], extra={"removed": removed})
    return removed


async def forever(ctx) -> None:
    """Sweep every `retention_interval_hours`, read each time so a change in the console applies without a restart."""
    await asyncio.sleep(FIRST_SWEEP)
    while True:
        try:
            if any((removed := await asyncio.to_thread(sweep, ctx)).values()):
                log.info("retention removed %d audit lines and %d memories", removed["audit"], removed["memories"])
        except Exception:
            log.exception("retention sweep failed")
        await asyncio.sleep(ctx.cfg.retention_interval_hours * 3600)
