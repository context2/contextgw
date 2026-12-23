# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Request dependencies: every REST call is authenticated from the bearer token it carries."""
from dataclasses import replace
from typing import Annotated, Any

from fastapi import Request, Security
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from contextgw.core.config import Config
from contextgw.guardrails.identity import authenticate, is_admin


def caller(cfg: Config, ctx: Any = None) -> Any:
    """The authenticated `Principal`, as a FastAPI parameter type."""
    bearer = HTTPBearer(auto_error=False)

    def who(request: Request, cred: Annotated[HTTPAuthorizationCredentials | None, Security(bearer)]):
        p = authenticate(f"Bearer {cred.credentials}" if cred else None, cfg, request.client and request.client.host)
        chosen = request.headers.get("x-cx-org")
        listing = request.url.path.startswith("/cx/v1/admin/console/orgs")  # the list is of every organization
        if not chosen or not ctx or not is_admin(p) or listing:
            return p
        if p.org is None and not ctx.tenancy.managed:  # a plain install's admin may work inside any one
            return replace(p, org=chosen) if chosen in cfg.orgs else p
        inner = ctx.tenancy.switch(p, chosen)  # a tenant's admin, inside one of its own; another tenant's is ignored
        return replace(p, org=inner) if inner else p

    return Annotated[Any, Security(who)]
