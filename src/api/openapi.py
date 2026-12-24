# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The FastAPI application: OpenAPI metadata under /cx/v1, and one error shape for every failure (RFC 9457)."""
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from contextgw.core.config import Config
from contextgw.core.model import VERSION, ContextgwError
from contextgw.guardrails.identity import challenge

PUBLIC = {"resource": ""}  # the gateway's public address, set once; behind a proxy the request URL says http


def problem(request: Request, e: ContextgwError) -> JSONResponse:
    """RFC 9457 problem details; a 401 carries an RFC 6750 challenge pointing at the RFC 9728 resource metadata."""
    headers = dict(e.headers)
    if e.status == 401:
        headers["WWW-Authenticate"] = challenge(PUBLIC["resource"] or str(request.base_url), request.url.path,
                                                bool(request.headers.get("authorization")))
    return JSONResponse(e.body(), status_code=e.status, headers=headers, media_type="application/problem+json")


def create_app(lifespan, cfg: Config) -> FastAPI:
    PUBLIC["resource"] = cfg.resource or ""
    app = FastAPI(title="Context Gateway", version=VERSION, lifespan=lifespan,
                  summary="Context provider: permission-aware, guardrailed context for agents.",
                  openapi_url="/cx/v1/openapi.json" if cfg.expose_docs else None,
                  docs_url="/cx/v1/docs" if cfg.expose_docs else None, redoc_url=None)

    @app.exception_handler(ContextgwError)
    async def api_error(request: Request, e: ContextgwError):
        return problem(request, e)

    @app.exception_handler(RequestValidationError)
    async def bad_request(request: Request, e: RequestValidationError):
        detail = "; ".join(f"{'.'.join(map(str, x['loc']))}: {x['msg']}" for x in e.errors())
        return problem(request, ContextgwError("invalid_request", detail))

    return app
