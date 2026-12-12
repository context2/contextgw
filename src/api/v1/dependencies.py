# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Request dependencies: every REST call is authenticated from the bearer token it carries."""
from typing import Annotated, Any

from fastapi import Request, Security
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from contextgw.core.config import Config
from contextgw.guardrails.identity import authenticate, select_org


def caller(cfg: Config) -> Any:
    """The authenticated `Principal`, as a FastAPI parameter type."""
    bearer = HTTPBearer(auto_error=False)

    def who(request: Request, cred: Annotated[HTTPAuthorizationCredentials | None, Security(bearer)]):
        p = authenticate(f"Bearer {cred.credentials}" if cred else None, cfg, request.client and request.client.host)
        return select_org(p, cfg, request.headers.get("x-cx-org"))

    return Annotated[Any, Security(who)]
