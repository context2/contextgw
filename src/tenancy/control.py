# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The adapter a control plane calls: connect, organizations, plans and usage, behind its own signed tokens."""
import importlib
import re
from pathlib import Path
from typing import Annotated, Any, Literal

import jwt
from fastapi import APIRouter, Depends, FastAPI, Query, Request
from fastapi.responses import RedirectResponse
from pydantic import Field

from contextgw.api.v1 import schemas as rq
from contextgw.core.config import (
    ORG_ID,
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
    description: str | None = None
    parent: str | None = None
    logo_url: str | None = None
    status: str | None = None
    plan: dict | None = None  # absent keeps the plan the organization has; an empty one clears it


class ModuleBody(rq.Request):
    extra: rq.Text  # the module's name
    version: str | None = Field(None, pattern=r"^\d+\.\d+\.\d+$")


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
    models = plan.get("models") or {}
    if not isinstance(models, dict) or not all(isinstance(k, str) and isinstance(v, str) for k, v in models.items()):
        raise ContextgwError("invalid_request", "plan models must map a model kind to a model name")
    plan_id = plan.get("id")
    if not isinstance(plan_id, str) or not re.match(ORG_ID, plan_id):
        raise ContextgwError("invalid_request", "plan id is lower case letters, digits and hyphens")
    name = TENANCY_PLANS.get(plan_id) or plan.get("name") or plan_id  # basic and pro keep their own names
    if not isinstance(name, str) or len(name) > 80:
        raise ContextgwError("invalid_request", "plan name is text of at most 80 characters")
    return {**{k: v for k, v in plan.items() if k in PLAN_KEYS}, "name": name}


def extension(name: str):
    """An optional console module, loaded when the control plane needs it."""
    try:
        return importlib.import_module(f"contextgw.extensions.{name}")
    except ImportError:
        raise ContextgwError("unavailable", f"the {name} extension is not installed on this gateway") from None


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

    def audited(claims: dict, op: str, org: str | None = None, error: str | None = None,
                detail: str | None = None) -> None:
        extra = {k: v for k, v in (("org", org), ("detail", detail)) if v}
        ctx._audit(request_id(), Principal(f"control:{claims['sub']}"), f"control.{op}", [], error=error,
                   extra=extra or None)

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
                "plans": TENANCY_PLANS, "modules": ["install", "update", "uninstall"], "models": {"routing": False},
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
        before = set(cfg.orgs)
        existing = cfg.orgs.get(org_id) or Org(org_id)
        sent = req.model_fields_set  # a field the call leaves out keeps the organization's value
        plan = existing.plan
        if req.plan is not None:
            plan = plan_checked(req.plan) if req.plan else {}

        def pick(field: str):
            return getattr(req, field) if field in sent else getattr(existing, field)

        org = tenancy.put(Org(org_id, pick("name") or org_id, pick("description") or "", pick("parent"),
                              pick("logo_url") or "", pick("status") or "active", True, plan))
        audited(claims, "put_org", org_id)
        return {**described(org), "created": org_id not in before}

    @api.delete("/orgs/{org_id}")
    def delete_org(claims: C, org_id: str, purge: bool = False):
        """Delete an organization; with purge, its spaces and their documents go first."""
        need_connection()
        purged = []
        if purge and org_id in cfg.orgs:
            if tenancy.descendants(org_id):
                raise ContextgwError("invalid_request", "delete this organization's children first")
            purged = [sid for sid, s in cfg.spaces.items() if s.org == org_id]
            owner = Principal(f"control:{claims['sub']}", role="admin", org=org_id)
            for space_id in purged:
                extension("console_spaces").console_delete_space(ctx, owner, {"space_id": space_id})
        tenancy.remove(org_id, sum(s.org == org_id for s in cfg.spaces.values()))
        audited(claims, "delete_org", org_id, detail=f"purged {len(purged)} spaces" if purge else None)
        return {"org_id": org_id, "deleted": True, "purged_spaces": purged}

    @api.get("/models")
    def models(claims: C):
        """What this gateway runs and what each organization's plan names; a plan's models are kept, not routed yet."""
        need_connection()
        return {"routing": False, "running": {"embedder": str(cfg.embedder), "reranker": str(cfg.reranker)},
                "orgs": {oid: tenancy.plan_of(oid).get("models") or {} for oid in cfg.orgs}}

    def platform(claims: dict) -> Principal:
        """The caller for platform actions: an admin bound to no organization, so no organization token can use them."""
        return Principal(f"control:{claims['sub']}", role="admin")

    def module_call(claims: dict, name: str, body: ModuleBody | None = None) -> dict:
        need_connection()
        console, operation = extension("console"), name.removeprefix("console_")
        what = f"{body.extra} {body.version or ''}".strip() if body else None
        try:
            if name == "console_modules":
                out = console.console_modules(ctx, platform(claims), {})
            else:
                out = getattr(console, name)(ctx, platform(claims), body.model_dump(exclude_none=True))
        except ContextgwError as e:
            audited(claims, operation, detail=what, error=e.code)
            raise
        audited(claims, operation, detail=what)
        return out

    @api.get("/modules")
    def modules(claims: C):
        return module_call(claims, "console_modules")

    @api.post("/modules/install")
    def module_install(claims: C, req: ModuleBody):
        return module_call(claims, "console_install", req)

    @api.post("/modules/update")
    def module_update(claims: C, req: ModuleBody):
        return module_call(claims, "console_update", req)

    @api.post("/modules/uninstall")
    def module_uninstall(claims: C, req: ModuleBody):
        return module_call(claims, "console_uninstall", req)

    @api.post("/restart", status_code=202)
    def restart(claims: C):
        """Restart the gateway process; nothing restarts unless the control plane asks."""
        need_connection()
        out = extension("console_models").console_restart(ctx, platform(claims), {})
        audited(claims, "restart")
        return out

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
    """On the console's own host, a request for / goes to the console (not needed when it is served at the root)."""

    def __init__(self, app: Any, host: str, home: str = "/console/"):
        self.app, self.host, self.home = app, host.lower(), home

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope["path"] in ("", "/"):
            headers = {k.decode().lower(): v.decode() for k, v in scope["headers"]}
            host = (headers.get("x-forwarded-host") or headers.get("host", "")).split(",")[0].split(":")[0].lower()
            if host == self.host:
                return await RedirectResponse(self.home, 308)(scope, receive, send)
        await self.app(scope, receive, send)
