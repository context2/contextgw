# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Organizations managed from the console: each owns its spaces and tokens, and root always exists."""

import logging
import threading
from typing import Annotated

from pydantic import StringConstraints

from contextgw.api.v1 import schemas as rq
from contextgw.core.config import Org
from contextgw.core.model import ROOT, ContextgwError
from contextgw.extensions import console_spaces as spaces
from contextgw.services.context import Context, operation

OrgId = Annotated[str, StringConstraints(pattern=r"^[a-z0-9][a-z0-9-]{0,39}$")]
KEY = "orgs"
DEFAULT = "default_org"
_lock = threading.Lock()


class OrgCreate(rq.Request):
    org_id: OrgId
    name: rq.Text


class OrgRename(rq.Request):
    org_id: OrgId
    name: rq.Text


class OrgRef(rq.Request):
    org_id: OrgId


def _saved(ctx: Context) -> dict[str, dict]:
    return spaces.setting(ctx, KEY, {}) or {}


def _persist(ctx: Context) -> None:
    spaces.save_setting(ctx, KEY, {o.org_id: {"name": o.name} for o in ctx.cfg.orgs.values()})


def _listed(ctx: Context) -> list[dict]:
    return [{"org_id": o.org_id, "name": o.name, "spaces": sum(s.org == o.org_id for s in ctx.cfg.spaces.values()),
             "default": o.org_id == ctx.cfg.default_org} for o in ctx.cfg.orgs.values()]


@operation(rq.Empty)
def console_orgs(ctx: Context, p, req) -> dict:
    ctx.require(p, "orgs:manage")
    return {"orgs": _listed(ctx), "current": ctx.org(p), "default_org": ctx.cfg.default_org}


@operation(OrgCreate)
def console_create_org(ctx: Context, p, req: OrgCreate) -> dict:
    ctx.require(p, "orgs:manage")
    with _lock:
        if req.org_id in ctx.cfg.orgs:
            raise ContextgwError("invalid_request", f"an organization '{req.org_id}' already exists")
        ctx.cfg.orgs = {**ctx.cfg.orgs, req.org_id: Org(req.org_id, req.name)}
        _persist(ctx)
    return {"org_id": req.org_id, "created": True}


@operation(OrgRename)
def console_rename_org(ctx: Context, p, req: OrgRename) -> dict:
    ctx.require(p, "orgs:manage")
    with _lock:
        if req.org_id not in ctx.cfg.orgs:
            raise ContextgwError("not_found", f"organization '{req.org_id}' not found")
        ctx.cfg.orgs = {**ctx.cfg.orgs, req.org_id: Org(req.org_id, req.name)}
        _persist(ctx)
    return {"org_id": req.org_id, "renamed": True}


@operation(OrgRef)
def console_delete_org(ctx: Context, p, req: OrgRef) -> dict:
    ctx.require(p, "orgs:delete")
    if req.org_id in (ROOT, ctx.cfg.default_org):
        raise ContextgwError("invalid_request", "the root and the default organization cannot be deleted")
    with _lock:
        if req.org_id not in ctx.cfg.orgs:
            raise ContextgwError("not_found", f"organization '{req.org_id}' not found")
        if any(s.org == req.org_id for s in ctx.cfg.spaces.values()):
            raise ContextgwError("invalid_request", "move or delete this organization's spaces first")
        ctx.cfg.orgs = {k: v for k, v in ctx.cfg.orgs.items() if k != req.org_id}
        _persist(ctx)
    return {"org_id": req.org_id, "deleted": True}


@operation(OrgRef)
def console_default_org(ctx: Context, p, req: OrgRef) -> dict:
    ctx.require(p, "orgs:manage")
    with _lock:
        if req.org_id not in ctx.cfg.orgs:
            raise ContextgwError("not_found", f"organization '{req.org_id}' not found")
        ctx.cfg.default_org = req.org_id
        spaces.save_setting(ctx, DEFAULT, req.org_id)
    ctx.pipeline.changed()
    return {"org_id": req.org_id, "default": True}


def load(ctx: Context) -> None:
    """At startup: the organizations created in the console join the ones values.yaml declares."""
    if (chosen := spaces.setting(ctx, DEFAULT)) and chosen in {*ctx.cfg.orgs, *_saved(ctx)}:
        ctx.cfg.default_org = chosen
    for org_id, saved in _saved(ctx).items():
        try:
            ctx.cfg.orgs = {**ctx.cfg.orgs, org_id: Org(org_id, str(saved.get("name") or org_id))}
        except (AttributeError, TypeError) as e:
            logging.getLogger("contextgw").warning("saved organization %s not loaded: %s", org_id, e)
