# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Organizations in the console: a tree of them, each owning spaces, tokens and agents; a control plane's are fixed."""
import re
import secrets
import time
from copy import deepcopy
from dataclasses import replace
from datetime import UTC, datetime
from typing import Annotated, Literal

from pydantic import StringConstraints

from contextgw.api.v1 import schemas as rq
from contextgw.core.config import ORG_ID, TENANCY_PLANS, TENANCY_STARTER
from contextgw.core.model import ROOT, ContextgwError, Org
from contextgw.extensions import console_members as members
from contextgw.providers.users import table
from contextgw.services.context import Context, operation

INVITE_DAYS = 14  # how long an invite waits for the person to accept it

OrgId = Annotated[str, StringConstraints(pattern=ORG_ID)]
Email = Annotated[str, StringConstraints(strip_whitespace=True, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")]


class OrgSave(rq.Request):
    org_id: OrgId
    name: rq.Text
    description: str = ""
    parent: OrgId | None = None
    logo_url: str = ""
    status: Literal["active", "suspended"] = "active"


class OrgRef(rq.Request):
    org_id: OrgId


class OrgInvite(rq.Request):
    email: Email
    org_id: OrgId
    role: Literal["admin", "developer", "member"] = "member"


class InviteRef(rq.Request):
    email: Email
    org_id: OrgId | None = None  # none withdraws every invite of this email the caller manages


def starter(ctx: Context) -> dict:
    """The plan a new organization starts on: the tenants' starter plan, Free unless identity.sso names another."""
    from contextgw.tenancy.control import plan_checked  # imported late: it needs the API schemas

    found = (ctx.cfg.sso or {}).get("tenants")
    plan = found.get("plan") if isinstance(found, dict) else None
    return deepcopy(plan_checked(plan or TENANCY_STARTER))


def _listed(ctx: Context, org: Org) -> dict:
    spaces = sum(s.org == org.org_id for s in ctx.cfg.spaces.values())
    plan = ctx.tenancy.plan_of(org.org_id) or {"id": "basic", "name": TENANCY_PLANS["basic"]}  # own, else a parent's
    plan = {k: v for k, v in plan.items() if k != "models"}  # the models a plan names are the operator's
    return {**org.as_dict(), "plan": plan, "spaces": spaces, "document_count": ctx.documents_of(org.org_id),
            "declared": org.org_id in ctx.tenancy.declared,
            "children": sorted(o.org_id for o in ctx.cfg.orgs.values() if o.parent == org.org_id)}


def _tenant_admin(ctx: Context, p) -> bool:
    """Whether the caller is bound to an organization of its own, not the platform: it may shape its own tenant."""
    return p.org not in (None, ROOT) and ctx.tenancy.reach(p, True) is not None


def _editable(ctx: Context, p, org_id: str) -> None:
    """Refuse what values.yaml declares and, with a control plane, a change by anyone but a tenant's admin."""
    if ctx.tenancy.managed and not _tenant_admin(ctx, p):
        raise ContextgwError("invalid_request", "organizations are managed by the control plane that is connected")
    if org_id in ctx.tenancy.declared and not ctx.tenancy.managed:  # a tenant's admin learns it only once in reach
        raise ContextgwError("invalid_request", f"organization '{org_id}' is declared in values.yaml")


def _tenant_change(ctx: Context, org_id: str, change: str) -> None:
    """With a control plane, a tenant's admin changes names, logos and children: never a status or a top one."""
    if not ctx.tenancy.managed:
        return
    if org_id in ctx.tenancy.declared:
        raise ContextgwError("invalid_request", f"organization '{org_id}' is declared in values.yaml")
    if change == "status":
        raise ContextgwError("invalid_request", "organizations are managed by the control plane that is connected")
    org = ctx.cfg.orgs.get(org_id)
    if change == "delete" and org is not None and org.parent is None:
        raise ContextgwError("invalid_request", "a top-level organization is the control plane's to delete")


def _tree(ctx: Context, inside: list[Org]) -> list[dict]:
    """The organizations as a tree, each parent before its children, with how deep each one sits."""
    ids, out = {o.org_id for o in inside}, []
    kids: dict[str | None, list[Org]] = {}
    for o in inside:
        kids.setdefault(o.parent if o.parent in ids else None, []).append(o)

    def walk(parent: str | None, depth: int) -> None:
        for o in sorted(kids.get(parent, []), key=lambda x: (x.org_id != ROOT, (x.name or x.org_id).lower())):
            out.append({**_listed(ctx, o), "depth": depth})
            walk(o.org_id, depth + 1)

    walk(None, 0)
    return out


def _limit(ctx: Context, p) -> dict:
    """How many organizations the caller's own tenant has, and how many it may (none is no cap); never a plan's."""
    uid = members.uid_of(ctx, p)
    top = (ctx.tenancy.home_of(uid) if uid else None) or ctx.tenancy.tenant_of(ctx.tenancy.org_of(p))
    return {"orgs": ctx.tenancy.org_cap(top), "used": ctx.tenancy.tenant_size(top) if top else 0}


def create_first(ctx: Context, p, root: str, name: str) -> str:
    """A person's first organization, made at onboarding inside their hidden root, on the starter plan."""
    ctx.tenancy.within(p, "orgs", lambda: ctx.tenancy.tenant_size(root), org_id=root)
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:34] or "org"
    base = f"o-{base}"[:34] if base.startswith("u-") else base  # never a handle shaped like a tenant's root
    org_id = next(o for o in (base, *(f"{base}-{secrets.token_hex(2)}" for _ in range(50))) if o not in ctx.cfg.orgs)
    ctx.tenancy.put(Org(org_id, name, parent=root, origin="console", plan=starter(ctx),
                        created_at=datetime.now(UTC).isoformat(timespec="seconds")))
    return org_id


@operation(rq.Empty)
def console_orgs(ctx: Context, p, req) -> dict:
    """The organizations the caller reaches, the one it is in, and whether a control plane manages them."""
    ctx.require_admin(p)
    reach = members.managed_reach(ctx, p)
    inside = [o for o in ctx.cfg.orgs.values() if (reach is None or o.org_id in reach)
              and not ctx.tenancy.hidden(o.org_id)]  # a tenant's hidden root is never listed
    top = [o for o in inside if o.parent is None or o.parent not in {i.org_id for i in inside}]  # not the inner ones
    current = ctx.tenancy.org_of(p)
    return {"orgs": [_listed(ctx, o) for o in top], "current": None if ctx.tenancy.hidden(current) else current,
            "default": ctx.cfg.default_org,
            "managed": ctx.tenancy.managed, "control_plane": ctx.tenancy.connection.get("name"),
            "platform": p.org in (None, ROOT), "tree": _tree(ctx, inside), "limit": _limit(ctx, p),
            "editable": not ctx.tenancy.managed or _tenant_admin(ctx, p)}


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
    _editable(ctx, p, req.org_id)
    existing = ctx.cfg.orgs.get(req.org_id)
    reach, root = members.managed_reach(ctx, p), members.own_root(ctx, p)
    if existing and (ctx.tenancy.hidden(req.org_id) or reach is not None and req.org_id not in reach):
        raise ContextgwError("not_found", f"organization '{req.org_id}' not found")
    _tenant_change(ctx, req.org_id, "status" if req.status != (existing.status if existing else "active") else "edit")
    if req.parent is not None:
        parent = req.parent
    elif existing:
        parent = existing.parent
    else:
        parent = root or (None if reach is None else ctx.tenancy.org_of(p))  # a person's own go in their tenant
    moved = existing is None or parent != existing.parent  # a top organization keeps its place when renamed
    if reach is not None and moved and (parent is None or parent not in reach and not (root and parent == root)):
        raise ContextgwError("forbidden", "an organization goes inside one you manage")
    if req.status != "active" and req.org_id == ctx.tenancy.org_of(p):
        raise ContextgwError("invalid_request", "you cannot suspend the organization you are signed in to")
    if existing:
        ctx.tenancy.put(replace(existing, name=req.name, description=req.description, parent=parent,
                                logo_url=req.logo_url, status=req.status))
        return {"org_id": req.org_id, "created": False}
    if parent is not None and (top := ctx.tenancy.tenant_of(parent)):
        ctx.tenancy.within(p, "orgs", lambda: ctx.tenancy.tenant_size(top), org_id=top)
    top = ctx.tenancy.tenant_of(parent) if parent is not None else None
    own = ctx.tenancy.managed or bool(top and ctx.tenancy.owned(top))  # a tenant's new one has its own plan, Free
    ctx.tenancy.put(Org(req.org_id, req.name, req.description, parent, req.logo_url, req.status, origin="console",
                        plan=starter(ctx) if own else {},
                        created_at=datetime.now(UTC).isoformat(timespec="seconds")))
    return {"org_id": req.org_id, "created": True}


@operation(OrgRef)
def console_delete_org(ctx: Context, p, req: OrgRef) -> dict:
    """Delete an organization with no spaces and no children."""
    ctx.require_admin(p)
    _editable(ctx, p, req.org_id)
    reach = members.managed_reach(ctx, p)
    if ctx.tenancy.hidden(req.org_id) or reach is not None and req.org_id not in reach:
        raise ContextgwError("not_found", f"organization '{req.org_id}' not found")
    _tenant_change(ctx, req.org_id, "delete")
    uid = members.uid_of(ctx, p)
    own = bool(uid) and ctx.tenancy.tenant_of(req.org_id) == ctx.tenancy.home_of(uid)  # the person's own tenant
    if req.org_id == ctx.tenancy.org_of(p) and not own:
        raise ContextgwError("invalid_request", "you cannot delete the organization you are signed in to")
    spaces = sum(s.org == req.org_id for s in ctx.cfg.spaces.values())
    if own and ctx.tenancy.owned(req.org_id) and not spaces:  # a root shown since it held data: hidden again
        ctx.tenancy.put(replace(ctx.cfg.orgs[req.org_id], hidden=True))
    else:
        ctx.tenancy.remove(req.org_id, spaces)
    return {"org_id": req.org_id, "deleted": True}  # deleting the last one sends the person back to onboarding


def _invitable(ctx: Context, p, org_id: str) -> None:
    ctx.require_admin(p)
    reach = members.managed_reach(ctx, p)
    if org_id not in ctx.cfg.orgs or ctx.tenancy.hidden(org_id) or (reach is not None and org_id not in reach):
        raise ContextgwError("not_found", f"organization '{org_id}' not found")


def _reached_invites(ctx: Context, p) -> dict[str, dict]:
    reach = members.managed_reach(ctx, p)
    return {k: i for k, i in members.invites(ctx).items() if reach is None or i.get("org") in reach}


@operation(OrgInvite)
def console_invite(ctx: Context, p, req: OrgInvite) -> dict:
    """Invite a person into an organization: they join it with this role once they accept."""
    ctx.require_admin(p)
    _invitable(ctx, p, req.org_id)
    email, now = req.email.lower(), int(time.time())
    held = members.invites(ctx).get(members.invite_key(email, req.org_id))
    if held and members.waiting(held):
        raise ContextgwError("conflict", "this person has an invite to this organization already")
    people = table(ctx.cfg, "users").all()
    joined = {uid for uid, u in people.items() if members.verified_email(u) == email}
    if any(m["uid"] in joined for m in members.org_members(ctx, req.org_id)):
        raise ContextgwError("conflict", "this person is a member of this organization already")
    members.rewrite_legacy(ctx, email)
    entry = {"org": req.org_id, "role": req.role, "invited_by": p.agent, "created_at": now,
             "expires_at": now + INVITE_DAYS * 86400}
    table(ctx.cfg, "invites").put(members.invite_key(email, req.org_id), entry)
    return {"email": email, **entry}


@operation(rq.Empty)
def console_invites(ctx: Context, p, req) -> dict:
    """The invites of the organizations the caller manages that are still waiting, newest first."""
    ctx.require_admin(p)
    shown = [{k: v for k, v in i.items() if k != "key"} for i in _reached_invites(ctx, p).values()
             if members.waiting(i)]
    return {"invites": sorted(shown, key=lambda i: i.get("created_at", 0), reverse=True)}


@operation(InviteRef)
def console_revoke_invite(ctx: Context, p, req: InviteRef) -> dict:
    """Withdraw an invite to an organization the caller manages."""
    ctx.require_admin(p)
    email = req.email.lower()
    found = [i for i in _reached_invites(ctx, p).values()
             if i["email"] == email and (req.org_id is None or i["org"] == req.org_id)]
    if not found:
        raise ContextgwError("not_found", "no such invite")
    for entry in found:
        table(ctx.cfg, "invites").take(entry["key"])
    return {"email": email, "org_id": req.org_id, "revoked": True}


@operation(OrgRef)
def console_org(ctx: Context, p, req: OrgRef) -> dict:
    """One organization the caller manages: what it holds against its plan's limits, today's use and its children."""
    from contextgw.tenancy.control import COUNTS, gauges  # imported late: it needs the API schemas

    ctx.require_admin(p)
    _invitable(ctx, p, req.org_id)
    org = ctx.cfg.orgs[req.org_id]
    plan = ctx.tenancy.plan_of(req.org_id)
    top = ctx.tenancy.tenant_of(req.org_id)
    return {**_listed(ctx, org), "gauges": gauges(ctx, req.org_id),
            "today": {c: ctx.tenancy.meter.used(req.org_id, c) for c in COUNTS},
            "limits": plan.get("limits") or {}, "billing": org.billing or {"status": "none"},
            "main": org.parent is None and not org.owner, "tenant": None if ctx.tenancy.hidden(top or "") else top,
            "children": [_listed(ctx, o) for o in ctx.cfg.orgs.values() if o.parent == req.org_id]}
