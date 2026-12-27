# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""An organization's plan and how much of it is used: for anyone who works in it, only their own organization."""
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter

from contextgw.api.v1 import schemas as rq
from contextgw.core.config import TENANCY_DAILY, TENANCY_PLANS
from contextgw.core.model import ContextgwError
from contextgw.extensions import console_members as members
from contextgw.providers.users import table
from contextgw.services.context import Context, operation

LIMITS = (  # limit, label, what it counts, what happens at it
    ("spaces", "Spaces", "spaces", "New spaces are blocked until you upgrade."),
    ("documents", "Documents", "documents", "New documents are refused until you upgrade."),
    ("tokens", "Access tokens", "tokens", "New tokens are blocked until you upgrade."),
    ("searches_per_day", "Searches today", "searches", "Searches are refused until tomorrow or upgrade."),
    ("requests_per_minute", "Requests per minute", None, "Calls slow down until the minute passes."),
    ("context_tokens_per_day", "Tokens today", "context_tokens", "Answers stop until tomorrow or an upgrade."),
    ("intelligence_calls_per_day", "Intelligence calls today", "intelligence_calls",
     "Intelligence calls are refused until tomorrow."),
)


SERIES_COUNTS = ("requests", "searches", "context_tokens", "intelligence_calls")  # what the usage chart shows


def series_of(ctx: Context, org: str) -> dict:
    """The last 24 hours hour by hour and the last 30 days day by day, with the counts of each."""
    now = datetime.now(UTC)
    first = (now - timedelta(days=29)).date()
    held = {r["day"]: r["counts"] for r in ctx.tenancy.meter.rows(since=first.isoformat(), org=org)}
    days = []
    for i in range(30):
        day = (first + timedelta(days=i)).isoformat()
        days.append({"day": day, **{k: int(held.get(day, {}).get(k, 0)) for k in SERIES_COUNTS}})
    hours = []
    for i in range(23, -1, -1):
        at = now - timedelta(hours=i)
        counts = held.get(at.date().isoformat(), {})
        hours.append({"hour": at.strftime("%Y-%m-%dT%H:00:00Z"),
                      **{k: int(counts.get(f"{k}@{at:%H}", 0)) for k in SERIES_COUNTS}})
    return {"days": days, "hours": hours}


def usage(ctx: Context, p, org: str) -> dict:
    from contextgw.tenancy.control import gauges  # imported late: it needs the API schemas

    plan = ctx.tenancy.plan_of(org) or {}
    limits, features = plan.get("limits") or {}, plan.get("features") or {}
    held = gauges(ctx, org)
    stats = []
    for key, label, counted, at_limit in LIMITS:
        if key == "intelligence_calls_per_day" and not features.get("intelligence"):
            continue  # a plan without intelligence shows no figure for it
        used = held.get(counted) if counted in held else ctx.tenancy.meter.used(org, counted) if counted else None
        stats.append({"key": key, "label": label, "used": used, "limit": limits.get(key), "at_limit": at_limit,
                      "daily": key in TENANCY_DAILY})
    top = ctx.tenancy.tenant_of(org)
    owner_uid = ctx.cfg.orgs[top].owner if top and top in ctx.cfg.orgs else None
    owner = table(ctx.cfg, "users").get(owner_uid) if owner_uid else None
    connectors = features.get("connectors", "*")
    return {"plan": TENANCY_PLANS.get(plan.get("id", ""), plan.get("name") or "Standard"), "stats": stats,
            "series": series_of(ctx, org), "memory": features.get("memory", True),
            "intelligence": bool(features.get("intelligence", True)),
            "connectors": "*" if connectors == "*" else sorted(connectors),
            "owner": bool(owner_uid) and members.uid_of(ctx, p) == owner_uid,
            "owner_name": (owner or {}).get("name") or (owner or {}).get("email")}


@operation(rq.Empty)
def console_usage(ctx: Context, p, req) -> dict:
    """The caller's own organization: its plan, each limit with what is used, and who may upgrade it."""
    ctx.require(p, "me:view")
    org = ctx.tenancy.org_of(p)
    if org not in ctx.cfg.orgs:
        raise ContextgwError("not_found", "no organization to show")
    return usage(ctx, p, org)


def mount(app, ctx: Context, P) -> None:
    api = APIRouter(prefix="/cx/v1/admin/console")

    @api.get("/usage")
    def get_usage(p: P):
        return console_usage(ctx, p, {})

    app.include_router(api)
