# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The FastAPI application: OpenAPI metadata under /cx/v1, and one error shape for every failure (RFC 9457)."""
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.middleware.gzip import GZipMiddleware

from contextgw.api.caching import ConditionalGet
from contextgw.core.config import Config
from contextgw.core.model import VERSION, ContextgwError
from contextgw.guardrails.identity import challenge


def problem(request: Request, e: ContextgwError) -> JSONResponse:
    """RFC 9457 problem details; a 401 carries an RFC 6750 Bearer challenge."""
    headers = dict(e.headers)
    if e.status == 401:
        headers["WWW-Authenticate"] = challenge(bool(request.headers.get("authorization")))
    return JSONResponse(e.body(), status_code=e.status, headers=headers, media_type="application/problem+json")


def create_app(lifespan, cfg: Config) -> FastAPI:
    app = FastAPI(title="Context Gateway", version=VERSION, lifespan=lifespan,
                  summary="Context provider: permission-aware, guardrailed context for agents.",
                  openapi_url="/cx/v1/openapi.json" if cfg.expose_docs else None,
                  docs_url="/cx/v1/docs" if cfg.expose_docs else None, redoc_url=None)
    app.add_middleware(ConditionalGet)
    app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=6)  # event streams are never compressed

    @app.exception_handler(ContextgwError)
    async def api_error(request: Request, e: ContextgwError):
        return problem(request, e)

    @app.exception_handler(RequestValidationError)
    async def bad_request(request: Request, e: RequestValidationError):
        detail = "; ".join(f"{'.'.join(map(str, x['loc']))}: {x['msg']}" for x in e.errors())
        return problem(request, ContextgwError("invalid_request", detail))

    return app
