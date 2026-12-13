# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""People: who signed in, their approval and role for administrators, and each person's own view of their access."""

import time
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, StringConstraints

from contextgw.api.v1 import schemas as rq
from contextgw.core.model import ContextgwError
from contextgw.extensions import sso
from contextgw.guardrails import identity, roles
from contextgw.providers.users import table
from contextgw.services.context import Context, operation

ID = r"^u_[0-9a-f]{24}$"
MAX_PERSONAL_HOURS = 24 * 30  # a personal token lasts at most a month, and a person holds a limited number
MAX_PERSONAL = 20
Group = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9._@:-]{1,128}$")]


def _sessions(ctx: Context, uid: str) -> list[str]:
    """The ids of a person's live sessions, and of the personal tokens that go with them."""
    now = time.time()
    return [jti for jti, e in identity.registry(ctx.cfg).all().items()
            if e.get("kind") in ("session", "personal", "oauth") and e.get("user") == uid and not e["revoked_at"]
            and e["expires_at"] > now]


def _end(ctx: Context, uid: str, kinds: tuple[str, ...] = ("session", "personal", "oauth")) -> int:
    """End a person's sessions, and their personal tokens unless only sessions are asked for."""
    registry = identity.registry(ctx.cfg)
    ended = [jti for jti in _sessions(ctx, uid) if (registry.get(jti) or {}).get("kind") in kinds]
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
    ctx.require(p, "users:view")
    people = table(ctx.cfg, "users").all()
    live = {}
    for e in identity.registry(ctx.cfg).all().values():
        if e.get("kind") == "session" and not e["revoked_at"] and e["expires_at"] > time.time():
            live[e.get("user")] = live.get(e.get("user"), 0) + 1
    listed = [{"id": uid, "email": u.get("email"), "name": u.get("name"), "sub": u["sub"],
               "role": roles.normal(u.get("role")),
               "status": u["status"], "roles": u.get("roles", []), "created_at": u.get("created_at"),
               "last_login_at": u.get("last_login_at"), "override": bool(u.get("role_override")),
               "sessions": live.get(uid, 0), "you": uid == _own(ctx, p)} for uid, u in people.items()]
    spec = sso.settings(ctx.cfg) or {}
    return {"people": sorted(listed, key=lambda u: u["last_login_at"] or 0, reverse=True), "sso": bool(spec),
            "mode": (spec.get("access") or {}).get("mode", "auto"),
            "catalog": [{"role": r, "about": roles.DESCRIPTIONS[r],
                         "assignable": r != roles.OWNER and not roles.outranks(r, p.role) or has_owner(p)}
                        for r in roles.ROLES]}


class UserAction(rq.Request):
    id: str = Field(pattern=ID)
    action: Literal["approve", "disable", "enable", "set_role", "sign_out"]
    role: Literal["owner", "admin", "developer", "member"] | None = None  # for set_role; none clears the override


def has_owner(p) -> bool:
    return identity.has(p, "users:owners")


def _may_set(ctx: Context, p, people, uid: str, person: dict, role: str | None) -> None:
    """Owners are made and changed only by owners, nobody grants a role above their own, the last owner stays."""
    current = roles.normal(person.get("role"))
    if (role == roles.OWNER or current == roles.OWNER) and not has_owner(p):
        raise ContextgwError("forbidden", "only an owner may make or change an owner")
    if role and roles.outranks(role, p.role):
        raise ContextgwError("forbidden", f"you cannot give a role above yours: {role}")
    if current == roles.OWNER and (role or current) != roles.OWNER:
        others = [i for i, u in people.all().items()
                  if i != uid and roles.normal(u.get("role")) == roles.OWNER and u.get("status") == "active"]
        if not others:
            raise ContextgwError("invalid_request",
                                 "the last owner cannot be demoted: make another person an owner first")


@operation(UserAction)
def console_user_action(ctx: Context, p, req: UserAction) -> dict:
    """Approve, disable or enable a person, set their role, or end their sessions."""
    ctx.require(p, "users:manage")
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
        _may_set(ctx, p, people, req.id, person, req.role)
        fields = {"role_override": req.role, "role": req.role or person.get("role")}
        people.update(req.id, **fields)
        _end(ctx, req.id)  # the session carries the role, so the new one applies at the next sign-in
    ended = _end(ctx, req.id, ("session",)) if req.action == "sign_out" else 0
    return {"id": req.id, "status": (people.get(req.id) or {}).get("status"), "sessions_ended": ended}


@operation(rq.Empty)
def my_access(ctx: Context, p, req) -> dict:
    """The signed-in person: who they are, and the spaces they may read and write."""
    entry = identity.registry(ctx.cfg).get(p.token) if p.token else None
    spaces = [{"space_id": sid, "name": s.name, "description": s.description, "write": ctx._allows(p, sid, "write")}
              for sid, s in ctx.spaces_of(p).items() if ctx._allows(p, sid, "read")]
    return {"sub": p.agent, "email": (entry or {}).get("email"), "name": (entry or {}).get("name"),
            "role": (entry or {}).get("role"), "admin": identity.is_admin(p),
            "groups": list(p.groups),
            "spaces": spaces, "memory_scope": ctx.cfg.memory_scope, "memories": len(ctx.memories.hits(p, None, 1000))}


def _session_person(ctx: Context, p) -> str:
    """The person a caller is, when they are signed in with a session: personal tokens cannot make more tokens."""
    entry = identity.registry(ctx.cfg).get(p.token) if p.token else None
    if not entry or entry.get("kind") != "session":
        raise ContextgwError("forbidden", "sign in to the console to manage your tokens")
    return entry["user"]


def _status(e: dict, now: float) -> str:
    return "revoked" if e["revoked_at"] else "expired" if e["expires_at"] <= now else "active"


@operation(rq.Empty)
def my_tokens(ctx: Context, p, req) -> dict:
    """The signed-in person's own tokens."""
    uid, now = _session_person(ctx, p), time.time()
    mine = [{"id": jti, "label": e.get("label"), "groups": e["groups"], "scopes": e["scopes"],
             "issued_at": e["issued_at"], "expires_at": e["expires_at"], "last_used_at": e.get("last_used_at"),
             "last_used_from": e.get("last_used_from"), "status": _status(e, now)}
            for jti, e in identity.registry(ctx.cfg).all().items()
            if e.get("kind") == "personal" and e.get("user") == uid]
    return {"tokens": sorted(mine, key=lambda t: t["issued_at"], reverse=True), "may": {
        "groups": [g.removeprefix("group:") for g in p.groups], "scopes": list(sso.USER_SCOPES),
        "max_hours": MAX_PERSONAL_HOURS}}


class MyToken(rq.Request):
    label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
    groups: list[Group] | None = Field(None, max_length=20)  # a subset of the person's own; none is all of them
    scopes: list[Literal["cx:search", "cx:read", "cx:write"]] | None = None
    ttl_hours: int = Field(168, ge=1, le=MAX_PERSONAL_HOURS)


@operation(MyToken)
def my_token_create(ctx: Context, p, req: MyToken) -> dict:
    """A token for the signed-in person: it is them, with the same groups or fewer, and is shown once."""
    uid, mine = _session_person(ctx, p), {g.removeprefix("group:") for g in p.groups}
    wanted = set(req.groups) if req.groups is not None else mine
    if not wanted <= mine:
        raise ContextgwError("forbidden", "a personal token cannot have a group you do not have")
    held = [e for e in identity.registry(ctx.cfg).all().values() if e.get("kind") == "personal"
            and e.get("user") == uid and not e["revoked_at"] and e["expires_at"] > time.time()]
    if len(held) >= MAX_PERSONAL:
        raise ContextgwError("invalid_request", f"you have {MAX_PERSONAL} tokens already: revoke one first")
    scopes = list(req.scopes or sso.USER_SCOPES)
    token, jti = identity.issue(
        Path(ctx.cfg.jwks).parent, p.agent, groups=sorted(wanted), aud=ctx.cfg.audience, iss=ctx.cfg.issuer,
        ttl=req.ttl_hours * 3600, scopes=scopes, reg=identity.registry(ctx.cfg), org=p.org,
        extra={"kind": "personal", "user": uid, "label": req.label})
    return {"token": token, "id": jti, "label": req.label, "groups": sorted(wanted), "scopes": scopes,
            "expires_in": req.ttl_hours * 3600}


@operation(rq.Empty)
def my_sessions(ctx: Context, p, req) -> dict:
    """The signed-in person's live console sessions, with the one in use marked."""
    uid, now = _session_person(ctx, p), time.time()
    live = [{"id": jti, "issued_at": e["issued_at"], "expires_at": e["expires_at"],
             "last_used_at": e.get("last_used_at"), "last_used_from": e.get("last_used_from"),
             "via": e.get("via", "sso"), "current": jti == p.token}
            for jti, e in identity.registry(ctx.cfg).all().items()
            if e.get("kind") == "session" and e.get("user") == uid and not e["revoked_at"] and e["expires_at"] > now]
    return {"sessions": sorted(live, key=lambda s: s["issued_at"], reverse=True)}


class SessionEnd(rq.Request):
    id: str | None = Field(None, pattern=r"^[\w.\-]{1,128}$")  # none ends every other session


@operation(SessionEnd)
def my_session_end(ctx: Context, p, req: SessionEnd) -> dict:
    """End one of the signed-in person's sessions, or all the others. The one in use ends by signing out."""
    uid, registry = _session_person(ctx, p), identity.registry(ctx.cfg)
    mine = {jti: e for jti, e in registry.all().items() if e.get("kind") == "session" and e.get("user") == uid
            and not e["revoked_at"] and jti != p.token}
    if req.id is not None and req.id not in mine:
        raise ContextgwError("not_found", "no such session, or it is the one in use: sign out to end that one")
    ended = [req.id] if req.id else list(mine)
    for jti in ended:
        identity.revoke(registry, jti)
    return {"ended": len(ended)}


class MyTokenRef(rq.Request):
    id: str = Field(pattern=r"^[\w.\-]{1,128}$")


@operation(MyTokenRef)
def my_token_revoke(ctx: Context, p, req: MyTokenRef) -> dict:
    """Revoke one of the signed-in person's own tokens."""
    uid, registry = _session_person(ctx, p), identity.registry(ctx.cfg)
    entry = registry.get(req.id)
    if not entry or entry.get("kind") != "personal" or entry.get("user") != uid:
        raise ContextgwError("not_found", "no such token")
    identity.revoke(registry, req.id)
    return {"id": req.id, "status": "revoked"}


def mount(app, ctx: Context, P) -> None:
    """Routes for the people who are not admins: their own access and questions, behind the console's cookie."""
    from contextgw.extensions import console_playground as playground

    @app.get("/cx/v1/me", include_in_schema=False)
    def me(p: P):
        return my_access(ctx, p, {})

    @app.get("/cx/v1/me/playground", include_in_schema=False)
    def my_info(p: P):
        return playground.my_playground(ctx, p, {})

    @app.get("/cx/v1/me/sessions", include_in_schema=False)
    def sessions(p: P):
        return my_sessions(ctx, p, {})

    @app.delete("/cx/v1/me/sessions", include_in_schema=False)
    def sessions_end_others(p: P):
        return my_session_end(ctx, p, {})

    @app.delete("/cx/v1/me/sessions/{session_id}", include_in_schema=False)
    def session_end(p: P, session_id: str):
        return my_session_end(ctx, p, {"id": session_id})

    @app.get("/cx/v1/me/tokens", include_in_schema=False)
    def tokens(p: P):
        return my_tokens(ctx, p, {})

    @app.post("/cx/v1/me/tokens", include_in_schema=False, status_code=201)
    def token_create(p: P, req: MyToken):
        return my_token_create(ctx, p, req)

    @app.delete("/cx/v1/me/tokens/{token_id}", include_in_schema=False)
    def token_revoke(p: P, token_id: str):
        return my_token_revoke(ctx, p, {"id": token_id})

    @app.post("/cx/v1/me/ask", include_in_schema=False)
    def my_question(p: P, req: playground.MyAsk):
        return playground.my_ask(ctx, p, req)
