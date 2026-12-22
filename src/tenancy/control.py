# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The adapter a control plane calls: connect, organizations, plans and usage, behind its own signed tokens."""
from pathlib import Path
from typing import Annotated, Any, Literal

import jwt
from fastapi import APIRouter, Depends, FastAPI, Query, Request
from fastapi.responses import RedirectResponse
from pydantic import Field

from contextgw.api.v1 import schemas as rq
from contextgw.core.config import (
    ORG_STATUSES,
    TENANCY_CONTROL_SCOPE,
    TENANCY_COUNTERS,
    TENANCY_FEATURES,
    TENANCY_LIMITS,
    TENANCY_PLANS,
    Config,
)
from contextgw.core.model import VERSION, ContextgwError, Org, Principal, request_id
from contextgw.guardrails import identity
from contextgw.guardrails.identity import ALGORITHMS, _keys
from contextgw.services.context import Context

ADAPTER = 1  # the version of this API, so a control plane can tell what it is talking to
PLAN_KEYS = ("id", "name", "limits", "features", "models")
COUNTS = ("requests", "errors", "context_tokens", *TENANCY_COUNTERS)  # what a usage row can hold


class Connect(rq.Request):
    name: rq.Text
    console_url: str | None = None


class OrgBody(rq.Request):
    name: str | None = None
    description: str = ""
    parent: str | None = None
    logo_url: str = ""
    status: str = "active"
    plan: dict | None = None  # absent keeps the plan the organization has; an empty one clears it


Group = Annotated[str, Field(pattern=r"^[A-Za-z0-9._@:-]{1,128}$")]


class MintToken(rq.Request):
    subject: str = Field(pattern=r"^[A-Za-z0-9._@-]{1,128}$")
    role: Literal["admin", "developer", "member"] | None = None
    groups: list[Group] = Field(default_factory=list, max_length=20)
    scopes: list[Literal["cx:search", "cx:read", "cx:write", "cx:spaces"]] = Field(default_factory=list, max_length=4)
    ttl_hours: int = Field(168, ge=1, le=8760)


def verify(cfg: Config, authorization: str | None) -> dict:
    """The claims of a control plane's token: signed by its key, for this gateway, short-lived and scoped to control."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise ContextgwError("unauthenticated", "missing control plane token")
    token = authorization[7:].strip()
    try:
        header = jwt.get_unverified_header(token)
        if header.get("alg") == "HS256" and cfg.control_secret:
            candidates, algorithms = [cfg.control_secret], ["HS256"]
        elif header.get("alg") in ALGORITHMS and cfg.control_jwks:
            candidates, algorithms = _keys(cfg.control_jwks, header.get("kid")), ALGORITHMS
        else:
            raise jwt.InvalidTokenError("unsupported signing algorithm")
        error: Exception = jwt.InvalidTokenError("no key")
        for key in candidates:
            try:
                claims = jwt.decode(token, key, algorithms=algorithms, audience=cfg.control_audience,
                                    issuer=cfg.control_issuer, options={"require": ["exp", "iat", "iss", "aud", "sub"]})
                break
            except jwt.InvalidSignatureError as e:
                error = e
        else:
            raise error
        if claims["exp"] - claims["iat"] > cfg.control_max_age:
            raise jwt.InvalidTokenError(f"lifetime above {cfg.control_max_age} seconds")
        if TENANCY_CONTROL_SCOPE not in str(claims.get("scope", "")).split():
            raise jwt.InvalidTokenError(f"missing the {TENANCY_CONTROL_SCOPE} scope")
        return claims
    except (jwt.PyJWTError, OSError, ValueError, TypeError) as e:
        raise ContextgwError("unauthenticated", f"invalid control plane token: {e}") from None


def plan_checked(plan: dict) -> dict:
    """A plan as the gateway keeps it; a limit or feature this gateway does not know is refused, not ignored."""
    if unknown := sorted(set(plan) - set(PLAN_KEYS)):
        raise ContextgwError("invalid_request", f"plan has no {unknown[0]}; it holds {', '.join(PLAN_KEYS)}")
    limits, features = plan.get("limits") or {}, plan.get("features") or {}
    if not isinstance(limits, dict) or not isinstance(features, dict):
        raise ContextgwError("invalid_request", "plan limits and features must be objects")
    for name, cap in limits.items():
        if name not in TENANCY_LIMITS:
            raise ContextgwError("invalid_request", f"plan limit {name} is not one of {', '.join(TENANCY_LIMITS)}")
        if isinstance(cap, bool) or not isinstance(cap, int) or cap < 0:
            raise ContextgwError("invalid_request", f"plan limit {name} must be a whole number, 0 or more")
    known = [*TENANCY_FEATURES, "connectors"]
    for name, value in features.items():
        if name not in known:
            raise ContextgwError("invalid_request", f"plan feature {name} is not one of {', '.join(known)}")
        if name in TENANCY_FEATURES and not isinstance(value, bool):
            raise ContextgwError("invalid_request", f"plan feature {name} must be true or false")
    connectors = features.get("connectors", "*")
    if connectors != "*" and not (isinstance(connectors, list) and all(isinstance(c, str) for c in connectors)):
        raise ContextgwError("invalid_request", "plan feature connectors must be * or a list of connector types")
    if plan.get("id") not in TENANCY_PLANS:
        raise ContextgwError("invalid_request", f"plan id must be one of {', '.join(TENANCY_PLANS)}")
    return {**{k: v for k, v in plan.items() if k in PLAN_KEYS}, "name": TENANCY_PLANS[plan["id"]]}


def gauges(ctx: Context, org_id: str) -> dict:
    """What an organization holds now: spaces, documents and live tokens."""
    spaces = [sid for sid, s in ctx.cfg.spaces.items() if s.org == org_id]
    return {"spaces": len(spaces), "documents": ctx.documents_of(org_id), "tokens": ctx.tokens_of(org_id)}


def mount(app: FastAPI, ctx: Context) -> None:
    """Add /cx/v1/control; without a configured control plane this is never called, so the routes do not exist."""
    cfg, tenancy = ctx.cfg, ctx.tenancy
    api = APIRouter(prefix="/cx/v1/control", tags=["control"])

    def caller(request: Request) -> dict:
        return verify(cfg, request.headers.get("authorization"))

    C = Annotated[dict, Depends(caller)]

    def audited(claims: dict, op: str, org: str | None = None, error: str | None = None) -> None:
        ctx._audit(request_id(), Principal(f"control:{claims['sub']}"), f"control.{op}", [], error=error,
                   extra={"org": org} if org else None)

    def need_connection() -> None:
        if not tenancy.managed:
            raise ContextgwError("invalid_request", "no control plane is connected: call POST /cx/v1/control/connect")

    def described(org: Org) -> dict:
        return {**org.as_dict(), "spaces": sum(s.org == org.org_id for s in ctx.cfg.spaces.values())}

    @api.get("/manifest")
    def manifest(claims: C):
        return {"adapter": ADAPTER, "version": VERSION, "connected": tenancy.managed, "limits": TENANCY_LIMITS,
                "features": {name: list(ops) for name, ops in TENANCY_FEATURES.items()} | {"connectors": "*"},
                "counters": list(COUNTS), "org_statuses": list(ORG_STATUSES), "plan_keys": list(PLAN_KEYS),
                "plans": TENANCY_PLANS,
                "console_host": cfg.control_console_host}

    @api.post("/connect")
    def connect(claims: C, req: Connect):
        out = tenancy.connect(req.name, req.console_url)
        audited(claims, "connect")
        return {**out, "adapter": ADAPTER}

    @api.delete("/connect")
    def disconnect(claims: C):
        out = tenancy.disconnect()
        audited(claims, "disconnect")
        return out

    @api.get("/orgs")
    def orgs(claims: C):
        need_connection()
        return {"orgs": [described(o) for o in cfg.orgs.values()]}

    @api.get("/orgs/{org_id}")
    def get_org(claims: C, org_id: str):
        need_connection()
        if org_id not in cfg.orgs:
            raise ContextgwError("not_found", f"organization '{org_id}' not found")
        return described(cfg.orgs[org_id])

    @api.put("/orgs/{org_id}")
    def put_org(claims: C, org_id: str, req: OrgBody):
        need_connection()
        if org_id in tenancy.declared:
            raise ContextgwError("invalid_request", "this organization is declared in values.yaml")
        existing = cfg.orgs.get(org_id)
        plan = existing.plan if existing else {}
        if req.plan is not None:
            plan = plan_checked(req.plan) if req.plan else {}
        org = tenancy.put(Org(org_id, req.name or org_id, req.description, req.parent, req.logo_url, req.status,
                              True, plan))
        audited(claims, "put_org", org_id)
        return {**described(org), "created": existing is None}

    @api.delete("/orgs/{org_id}")
    def delete_org(claims: C, org_id: str):
        need_connection()
        tenancy.remove(org_id, sum(s.org == org_id for s in cfg.spaces.values()))
        audited(claims, "delete_org", org_id)
        return {"org_id": org_id, "deleted": True}

    @api.post("/orgs/{org_id}/tokens", status_code=201)
    def mint(claims: C, org_id: str, req: MintToken):
        """A token inside an organization, for its first administrator or an integration; shown once."""
        need_connection()
        if org_id not in cfg.orgs:
            raise ContextgwError("not_found", f"organization '{org_id}' not found")
        reg = identity.registry(cfg)
        if reg is None:
            raise ContextgwError("invalid_request", "this gateway does not issue its own tokens")
        token, jti = identity.issue(Path(cfg.jwks).parent, req.subject, groups=req.groups, aud=cfg.audience,
                                    iss=cfg.issuer, ttl=req.ttl_hours * 3600, scopes=req.scopes, role=req.role, reg=reg,
                                    extra={"owner": f"control:{claims['sub']}"}, org=org_id)
        audited(claims, "mint_token", org_id)
        return {"token": token, "id": jti, "org_id": org_id, "subject": req.subject, "role": req.role,
                "expires_in": req.ttl_hours * 3600}

    @api.get("/orgs/{org_id}/usage")
    def org_usage(claims: C, org_id: str):
        need_connection()
        if org_id not in cfg.orgs:
            raise ContextgwError("not_found", f"organization '{org_id}' not found")
        today = {c: tenancy.meter.used(org_id, c) for c in COUNTS}
        return {"org_id": org_id, "gauges": gauges(ctx, org_id), "today": today,
                "limits": tenancy.plan_of(org_id).get("limits") or {}}

    @api.get("/usage")
    def usage(claims: C, since: Annotated[str | None, Query(pattern=r"^\d{4}-\d{2}-\d{2}$")] = None,
              org: str | None = None):
        need_connection()
        return {"since": since, "usage": tenancy.meter.rows(since, org)}

    app.include_router(api)


class ConsoleHost:
    """On the console's own host, a request for / goes to the console: the same build serves both hosts."""

    def __init__(self, app: Any, host: str):
        self.app, self.host = app, host.lower()

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope["path"] in ("", "/"):
            headers = {k.decode().lower(): v.decode() for k, v in scope["headers"]}
            host = (headers.get("x-forwarded-host") or headers.get("host", "")).split(",")[0].split(":")[0].lower()
            if host == self.host:
                return await RedirectResponse("/console/", 308)(scope, receive, send)
        await self.app(scope, receive, send)
