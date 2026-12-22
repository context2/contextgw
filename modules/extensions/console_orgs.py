# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Organizations in the console: a tree of them, each owning spaces, tokens and agents; a control plane's are fixed."""
from typing import Annotated, Literal

from pydantic import StringConstraints

from contextgw.api.v1 import schemas as rq
from contextgw.core.config import ORG_ID, TENANCY_PLANS
from contextgw.core.model import ROOT, ContextgwError, Org
from contextgw.services.context import Context, operation

OrgId = Annotated[str, StringConstraints(pattern=ORG_ID)]


class OrgSave(rq.Request):
    org_id: OrgId
    name: rq.Text
    description: str = ""
    parent: OrgId | None = None
    logo_url: str = ""
    status: Literal["active", "suspended"] = "active"


class OrgRef(rq.Request):
    org_id: OrgId


def _listed(ctx: Context, org: Org) -> dict:
    spaces = sum(s.org == org.org_id for s in ctx.cfg.spaces.values())
    plan = org.plan or {"id": "basic", "name": TENANCY_PLANS["basic"]}  # an organization is on Basic until it is on Pro
    plan = {k: v for k, v in plan.items() if k != "models"}  # the models a plan names are the operator's
    return {**org.as_dict(), "plan": plan, "spaces": spaces, "declared": org.org_id in ctx.tenancy.declared,
            "children": sorted(o.org_id for o in ctx.cfg.orgs.values() if o.parent == org.org_id)}


def _editable(ctx: Context, org_id: str) -> None:
    """Refuse a change the console may not make: with a control plane, to anything; to what values.yaml declares."""
    if ctx.tenancy.managed:
        raise ContextgwError("invalid_request", "organizations are managed by the control plane that is connected")
    if org_id in ctx.tenancy.declared:
        raise ContextgwError("invalid_request", f"organization '{org_id}' is declared in values.yaml")


@operation(rq.Empty)
def console_orgs(ctx: Context, p, req) -> dict:
    """The organizations the caller reaches, the one it is in, and whether a control plane manages them."""
    ctx.require_admin(p)
    reach = ctx.tenancy.reach(p, True)
    inside = [o for o in ctx.cfg.orgs.values() if reach is None or o.org_id in reach]
    top = [o for o in inside if o.parent is None or o.parent not in {i.org_id for i in inside}]  # not the inner ones
    return {"orgs": [_listed(ctx, o) for o in top], "current": ctx.tenancy.org_of(p), "default": ctx.cfg.default_org,
            "managed": ctx.tenancy.managed, "control_plane": ctx.tenancy.connection.get("name"),
            "platform": p.org in (None, ROOT)}


@operation(OrgRef)
def console_default_org(ctx: Context, p, req: OrgRef) -> dict:
    """Make an organization the default: where a token with no org claim, and a new space, belong."""
    ctx.require_admin(p)
    ctx.require_platform(p)
    ctx.tenancy.set_default(req.org_id)
    return {"org_id": req.org_id, "default": True}


@operation(OrgSave)
def console_save_org(ctx: Context, p, req: OrgSave) -> dict:
    """Create an organization, or change one: its name, description, parent, logo and whether it is suspended."""
    ctx.require_admin(p)
    _editable(ctx, req.org_id)
    reach = ctx.tenancy.reach(p, True)
    existing = ctx.cfg.orgs.get(req.org_id)
    if existing and reach is not None and req.org_id not in reach:
        raise ContextgwError("not_found", f"organization '{req.org_id}' not found")
    if req.parent is not None:
        parent = req.parent
    elif existing:
        parent = existing.parent
    else:
        parent = None if reach is None else ctx.tenancy.org_of(p)  # a new one goes inside the caller's own
    if reach is not None and (parent is None or parent not in reach):
        raise ContextgwError("forbidden", "an organization goes inside one you manage")
    if req.status != "active" and req.org_id == ctx.tenancy.org_of(p):
        raise ContextgwError("invalid_request", "you cannot suspend the organization you are signed in to")
    ctx.tenancy.put(Org(req.org_id, req.name, req.description, parent, req.logo_url, req.status,
                        plan=existing.plan if existing else {}))
    return {"org_id": req.org_id, "created": existing is None}


@operation(OrgRef)
def console_delete_org(ctx: Context, p, req: OrgRef) -> dict:
    """Delete an organization with no spaces and no children."""
    ctx.require_admin(p)
    _editable(ctx, req.org_id)
    reach = ctx.tenancy.reach(p, True)
    if reach is not None and req.org_id not in reach:
        raise ContextgwError("not_found", f"organization '{req.org_id}' not found")
    if req.org_id == ctx.tenancy.org_of(p):
        raise ContextgwError("invalid_request", "you cannot delete the organization you are signed in to")
    ctx.tenancy.remove(req.org_id, sum(s.org == req.org_id for s in ctx.cfg.spaces.values()))
    return {"org_id": req.org_id, "deleted": True}
