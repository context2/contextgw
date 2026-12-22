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
        # only a plain install's admin with no organization of its own may work inside another one
        if (chosen and ctx and p.org is None and is_admin(p) and not ctx.tenancy.managed and chosen in cfg.orgs
                and not request.url.path.startswith("/cx/v1/admin/console/orgs")):  # the list is of every organization
            return replace(p, org=chosen)
        return p

    return Annotated[Any, Security(who)]
