# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Members of organizations and invites to them: a person keeps their own tenant and joins others when invited."""
import time
from datetime import UTC, datetime
from typing import Literal

from contextgw.api.v1 import schemas as rq
from contextgw.core.config import TENANCY_PLANS
from contextgw.core.model import ContextgwError
from contextgw.guardrails import identity
from contextgw.providers.users import table
from contextgw.services.context import Context, operation

MEMBER_ROLES = ("admin", "developer", "member")


def tenant_caller(ctx: Context, p) -> bool:
    """Whether the caller is a customer: bound to an organization of a hosted gateway, not the operator."""
    return ctx.tenancy.customer(p)


def member_key(org_id: str, uid: str) -> str:
    return f"{org_id}|{uid}"


def invite_key(email: str, org_id: str) -> str:
    return f"{email.lower()}|{org_id}"


def verified_email(record: dict | None) -> str | None:
    """A person's email only when the provider vouched for it at their last sign-in."""
    email = (record or {}).get("email")
    return email.lower() if email and (record or {}).get("subject") == email else None


def plan_name(ctx: Context, org_id: str) -> str:
    """The plan an organization is on, by its display name (Basic, Standard, Ultimate)."""
    plan = ctx.tenancy.plan_of(org_id)
    return TENANCY_PLANS.get(plan.get("id", ""), plan.get("name") or "Standard")


def memberships(ctx: Context, uid: str, members: dict[str, dict] | None = None) -> list[dict]:
    """Where a person may work: every organization of their own tenant, then each one they joined."""
    out: list[dict] = []
    if home := ctx.tenancy.home_of(uid):
        for oid in [o for o in (home, *sorted(ctx.tenancy.descendants(home))) if not ctx.tenancy.hidden(o)]:
            org = ctx.cfg.orgs[oid]
            out.append({"org_id": oid, "tenant": home, "name": org.name or oid, "relation": "owner",
                        "role": "admin", "joined_at": org.created_at or None, "plan": plan_name(ctx, oid)})
    held = {m["org_id"] for m in out}
    rows = members if members is not None else table(ctx.cfg, "members").all()
    for row in sorted(rows.values(), key=lambda r: str(r.get("joined_at") or "")):
        oid = row.get("org")
        if row.get("uid") != uid or oid in held or oid not in ctx.cfg.orgs or not (top := ctx.tenancy.tenant_of(oid)) \
                or ctx.tenancy.hidden(oid):
            continue
        held.add(oid)
        out.append({"org_id": oid, "tenant": top, "name": ctx.cfg.orgs[oid].name or oid, "relation": "member",
                    "role": row.get("role") or "member", "joined_at": row.get("joined_at"),
                    "plan": plan_name(ctx, oid)})
    return out


def own_root(ctx: Context, p) -> str | None:
    """The root of the signed-in person's own tenant, when hidden: where the organizations they create go."""
    uid = uid_of(ctx, p)
    home = ctx.tenancy.home_of(uid) if uid else None
    return home if home and ctx.tenancy.hidden(home) else None


def managed_reach(ctx: Context, p) -> frozenset[str] | None:
    """The organizations an admin manages in the console: those it reaches, and each one of its own tenant."""
    reach = ctx.tenancy.reach(p, True)
    uid = uid_of(ctx, p)
    home = ctx.tenancy.home_of(uid) if uid and reach is not None else None
    if not home:
        return reach
    return reach | {o for o in (home, *ctx.tenancy.descendants(home)) if not ctx.tenancy.hidden(o)}


def invites(ctx: Context) -> dict[str, dict]:
    """Every invite by `email|org`; one saved before 0.13 under the email alone reads as the same key."""
    out: dict[str, dict] = {}
    for key, entry in table(ctx.cfg, "invites").all().items():
        email, _, org = key.rpartition("|") if "|" in key else (key, "", entry.get("org") or "")
        if org:
            out[invite_key(email, org)] = {**entry, "email": email.lower(), "org": org, "key": key}
    return out


def invitations_for(ctx: Context, email: str | None) -> list[dict]:
    """The invites still waiting for this email, with the organizations and tenants they name."""
    out = []
    for entry in invites(ctx).values() if email else ():
        org = ctx.cfg.orgs.get(entry["org"])
        if entry["email"] != email or entry.get("expires_at", 0) <= time.time() or org is None:
            continue
        top = ctx.tenancy.tenant_of(org.org_id)
        shown = top and not ctx.tenancy.hidden(top)  # a hidden root has no name to show
        out.append({"org_id": org.org_id, "name": org.name or org.org_id, "tenant": top,
                    "tenant_name": (ctx.cfg.orgs[top].name or top) if shown else None, "role": entry.get("role"),
                    "invited_by": entry.get("invited_by"), "expires_at": entry.get("expires_at")})
    return sorted(out, key=lambda i: i["org_id"])


def rewrite_legacy(ctx: Context, email: str) -> None:
    """Move an invite kept under the email alone to its `email|org` key, the next time that email is written."""
    tbl = table(ctx.cfg, "invites")
    old = tbl.take(email.lower())
    if old and old.get("org"):
        tbl.put(invite_key(email, old["org"]), old)


def waiting(entry: dict) -> bool:
    return entry.get("expires_at", 0) > time.time()


def uid_of(ctx: Context, p) -> str | None:
    """The person a session belongs to: their users-table key, from the token the request carries."""
    reg = identity.registry(ctx.cfg)
    entry = reg.get(p.token) if reg is not None and p.token else None
    return (entry or {}).get("user")


def org_members(ctx: Context, org_id: str) -> list[dict]:
    """Who works in an organization: the tenant's owner first, then the people who joined it."""
    people = table(ctx.cfg, "users").all()
    top = ctx.tenancy.tenant_of(org_id)
    owner = ctx.cfg.orgs[top].owner if top and top in ctx.cfg.orgs else ""
    out = []
    if owner:
        who = people.get(owner) or {}
        out.append({"uid": owner, "email": who.get("email"), "name": who.get("name"), "role": "admin",
                    "relation": "owner", "joined_at": ctx.cfg.orgs[top].created_at or who.get("created_at") or None})
    for row in table(ctx.cfg, "members").all().values():
        if row.get("org") == org_id and row.get("uid") != owner:
            who = people.get(row["uid"]) or {}
            out.append({"uid": row["uid"], "email": who.get("email"), "name": who.get("name"),
                        "role": row.get("role") or "member", "relation": "member", "joined_at": row.get("joined_at")})
    return out


def join(ctx: Context, uid: str, org_id: str, role: str, invited_by: str | None) -> dict:
    """Make a membership, or return the one already there."""
    tbl = table(ctx.cfg, "members")
    key = member_key(org_id, uid)
    if found := tbl.get(key):
        return found
    row = {"org": org_id, "uid": uid, "role": role if role in MEMBER_ROLES else "member", "invited_by": invited_by,
           "joined_at": datetime.now(UTC).isoformat(timespec="seconds")}
    tbl.put(key, row)
    return row


def end_org_sessions(ctx: Context, uid: str, org_ids: set[str]) -> int:
    """End a person's console sessions inside these organizations, so a removal holds at once."""
    reg, ended = identity.registry(ctx.cfg), 0
    for jti, entry in (reg.all().items() if reg is not None else ()):
        if entry.get("kind") == "session" and entry.get("user") == uid and entry.get("org") in org_ids \
                and not entry.get("revoked_at"):
            identity.revoke(reg, jti)
            ended += 1
    return ended


def backfill(ctx: Context) -> int:
    """Once: a person an invite placed before 0.13 gets a members row for that organization; safe to run again."""
    made, joined = 0, table(ctx.cfg, "members")
    for uid, record in table(ctx.cfg, "users").all().items():
        org = record.get("org")
        if org and not record.get("tenant_owner") and org in ctx.cfg.orgs and not joined.get(member_key(org, uid)):
            created = record.get("created_at")
            joined.put(member_key(org, uid), {
                "org": org, "uid": uid, "role": record.get("org_role") or "member",
                "invited_by": record.get("invited_by"),
                "joined_at": datetime.fromtimestamp(created, UTC).isoformat(timespec="seconds")
                if isinstance(created, int | float) else None})
            made += 1
    return made


# What a person does with the invites sent to them

def invitations(ctx: Context, record: dict | None) -> list[dict]:
    """The invites waiting for a person's verified email, with the organizations they name."""
    return invitations_for(ctx, verified_email(record))


def accept(ctx: Context, uid: str, record: dict | None, org_id: str) -> dict:
    """Join the organization an invite names; accepting again returns the same membership."""
    email = verified_email(record)
    if not email:
        raise ContextgwError("forbidden", "verify your email with your sign-in provider to accept invites")
    already = table(ctx.cfg, "members").get(member_key(org_id, uid))
    entry = invites(ctx).get(invite_key(email, org_id))
    if already and org_id in ctx.cfg.orgs:
        if entry:
            table(ctx.cfg, "invites").take(entry["key"])
        return already
    if not entry or not waiting(entry) or org_id not in ctx.cfg.orgs:
        raise ContextgwError("not_found", "no invite to this organization is waiting for you")
    row = join(ctx, uid, org_id, entry.get("role") or "member", entry.get("invited_by"))
    table(ctx.cfg, "invites").take(entry["key"])
    return row


def decline(ctx: Context, record: dict | None, org_id: str) -> bool:
    email = verified_email(record)
    entry = invites(ctx).get(invite_key(email, org_id)) if email else None
    if not entry:
        raise ContextgwError("not_found", "no invite to this organization is waiting for you")
    table(ctx.cfg, "invites").take(entry["key"])
    return True


# What an organization's admin does with its members

class MemberRef(rq.Request):
    org_id: str
    uid: str


class RoleBody(rq.Request):
    role: Literal["admin", "developer", "member"]


class MemberRole(MemberRef, RoleBody):
    pass


def _in_reach(ctx: Context, p, org_id: str) -> None:
    ctx.require_admin(p)
    reach = managed_reach(ctx, p)
    if org_id not in ctx.cfg.orgs or ctx.tenancy.hidden(org_id) or (reach is not None and org_id not in reach):
        raise ContextgwError("not_found", f"organization '{org_id}' not found")


class OrgOnly(rq.Request):
    org_id: str


@operation(OrgOnly)
def console_org_members(ctx: Context, p, req: OrgOnly) -> dict:
    """The people of an organization the caller manages, its owner first."""
    ctx.require_admin(p)
    _in_reach(ctx, p, req.org_id)
    return {"org_id": req.org_id, "members": org_members(ctx, req.org_id)}


@operation(MemberRole)
def console_set_member(ctx: Context, p, req: MemberRole) -> dict:
    """Change what a member may do in an organization; the owner's own role never changes."""
    ctx.require_admin(p)
    _in_reach(ctx, p, req.org_id)
    top = ctx.tenancy.tenant_of(req.org_id)
    if top and ctx.cfg.orgs[top].owner == req.uid:
        raise ContextgwError("invalid_request", "the owner's role cannot change")
    row = table(ctx.cfg, "members").update(member_key(req.org_id, req.uid), role=req.role)
    if row is None:
        raise ContextgwError("not_found", "this person is not a member of this organization")
    end_org_sessions(ctx, req.uid, {req.org_id})  # their next session carries the new role
    return {"org_id": req.org_id, "uid": req.uid, "role": req.role}


def remove_member(ctx: Context, org_id: str, uid: str) -> dict:
    top = ctx.tenancy.tenant_of(org_id)
    if top and ctx.cfg.orgs[top].owner == uid:
        raise ContextgwError("invalid_request", "the owner cannot leave their own organization")
    if table(ctx.cfg, "members").take(member_key(org_id, uid)) is None:
        raise ContextgwError("not_found", "this person is not a member of this organization")
    end_org_sessions(ctx, uid, {org_id, *ctx.tenancy.descendants(org_id)})
    record = table(ctx.cfg, "users").get(uid)
    if record and record.get("org") == org_id:
        table(ctx.cfg, "users").update(uid, org=ctx.tenancy.home_of(uid))  # they come back to their own
    return {"org_id": org_id, "uid": uid, "removed": True}


@operation(MemberRef)
def console_remove_member(ctx: Context, p, req: MemberRef) -> dict:
    """Remove a member from an organization the caller manages; their tokens stay theirs to revoke."""
    ctx.require_admin(p)
    _in_reach(ctx, p, req.org_id)
    return remove_member(ctx, req.org_id, req.uid)
