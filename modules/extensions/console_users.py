# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""People: who signed in, their approval and role for administrators, and each person's own view of their access."""

import time
from typing import Literal

from pydantic import Field

from contextgw.api.v1 import schemas as rq
from contextgw.core.model import ContextgwError
from contextgw.extensions import sso
from contextgw.guardrails import identity
from contextgw.providers.users import table
from contextgw.services.context import Context, operation

ID = r"^u_[0-9a-f]{24}$"


def _sessions(ctx: Context, uid: str) -> list[str]:
    """The ids of a person's live sessions."""
    now = time.time()
    return [jti for jti, e in identity.registry(ctx.cfg).all().items()
            if e.get("kind") == "session" and e.get("user") == uid and not e["revoked_at"] and e["expires_at"] > now]


def _end(ctx: Context, uid: str) -> int:
    registry = identity.registry(ctx.cfg)
    ended = _sessions(ctx, uid)
    for jti in ended:
        identity.revoke(registry, jti)
    return len(ended)


def _own(ctx: Context, p) -> str | None:
    """The person this caller is, by their session."""
    entry = identity.registry(ctx.cfg).get(p.token) if p.token else None
    return entry.get("user") if entry else None


@operation(rq.Empty)
def console_users(ctx: Context, p, req) -> dict:
    """Everyone who has signed in, with their role and status, newest sign-in first."""
    ctx.require_admin(p)
    people = table(ctx.cfg, "users").all()
    live = {}
    for e in identity.registry(ctx.cfg).all().values():
        if e.get("kind") == "session" and not e["revoked_at"] and e["expires_at"] > time.time():
            live[e.get("user")] = live.get(e.get("user"), 0) + 1
    listed = [{"id": uid, "email": u.get("email"), "name": u.get("name"), "sub": u["sub"], "role": u.get("role"),
               "status": u["status"], "groups": u.get("groups", []), "created_at": u.get("created_at"),
               "last_login_at": u.get("last_login_at"), "override": bool(u.get("role_override")),
               "sessions": live.get(uid, 0), "you": uid == _own(ctx, p)} for uid, u in people.items()]
    spec = sso.settings(ctx.cfg) or {}
    return {"people": sorted(listed, key=lambda u: u["last_login_at"] or 0, reverse=True), "sso": bool(spec),
            "mode": (spec.get("access") or {}).get("mode", "auto")}


class UserAction(rq.Request):
    id: str = Field(pattern=ID)
    action: Literal["approve", "disable", "enable", "set_role", "sign_out"]
    role: Literal["admin", "user"] | None = None  # for set_role; none clears the override


@operation(UserAction)
def console_user_action(ctx: Context, p, req: UserAction) -> dict:
    """Approve, disable or enable a person, set their role, or end their sessions."""
    ctx.require_admin(p)
    people = table(ctx.cfg, "users")
    person = people.get(req.id)
    if person is None:
        raise ContextgwError("not_found", "no such person")
    if req.id == _own(ctx, p) and req.action in ("disable", "set_role"):
        raise ContextgwError("invalid_request", "you cannot change your own role or disable yourself")
    if req.action == "approve" and person["status"] != "pending":
        raise ContextgwError("invalid_request", "only a person waiting for approval can be approved")
    if req.action == "approve" or req.action == "enable":
        people.update(req.id, status="active")
    elif req.action == "disable":
        people.update(req.id, status="disabled")
        _end(ctx, req.id)
    elif req.action == "set_role":
        fields = {"role_override": req.role, "role": req.role or person.get("role")}
        people.update(req.id, **fields)
        _end(ctx, req.id)  # the session carries the role, so the new one applies at the next sign-in
    ended = _end(ctx, req.id) if req.action == "sign_out" else 0
    return {"id": req.id, "status": (people.get(req.id) or {}).get("status"), "sessions_ended": ended}


@operation(rq.Empty)
def my_access(ctx: Context, p, req) -> dict:
    """The signed-in person: who they are, and the spaces they may read and write."""
    entry = identity.registry(ctx.cfg).get(p.token) if p.token else None
    spaces = [{"space_id": sid, "name": s.name, "description": s.description, "write": ctx._allows(p, sid, "write")}
              for sid, s in ctx.spaces_of(p).items() if ctx._allows(p, sid, "read")]
    return {"sub": p.agent, "email": (entry or {}).get("email"), "name": (entry or {}).get("name"),
            "role": (entry or {}).get("role"), "admin": identity.is_admin(p, ctx.cfg.admin), "groups": list(p.groups),
            "spaces": spaces, "memory_scope": ctx.cfg.memory_scope, "memories": len(ctx.memories.hits(p, None, 1000))}


def mount(app, ctx: Context, P) -> None:
    """Routes for the people who are not admins: their own access and questions, behind the console's cookie."""
    from contextgw.extensions import console_playground as playground

    @app.get("/cx/v1/me", include_in_schema=False)
    def me(p: P):
        return my_access(ctx, p, {})

    @app.get("/cx/v1/me/playground", include_in_schema=False)
    def my_info(p: P):
        return playground.my_playground(ctx, p, {})

    @app.post("/cx/v1/me/ask", include_in_schema=False)
    def my_question(p: P, req: playground.MyAsk):
        return playground.my_ask(ctx, p, req)
