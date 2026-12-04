# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""The FastAPI application: OpenAPI metadata under /cx/v1, and one error shape for every failure (RFC 9457)."""
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from cx.core.model import VERSION, CXError
from cx.guardrails.identity import challenge


def problem(request: Request, e: CXError) -> JSONResponse:
    """RFC 9457 problem details; a 401 carries an RFC 6750 challenge pointing at the RFC 9728 resource metadata."""
    headers = dict(e.headers)
    if e.status == 401:
        headers["WWW-Authenticate"] = challenge(str(request.base_url), request.url.path,
                                                bool(request.headers.get("authorization")))
    return JSONResponse(e.body(), status_code=e.status, headers=headers, media_type="application/problem+json")


def create_app(lifespan) -> FastAPI:
    app = FastAPI(title="Context Gateway", version=VERSION, lifespan=lifespan,
                  summary="Context provider: permission-aware, guardrailed context for agents.",
                  openapi_url="/cx/v1/openapi.json", docs_url="/cx/v1/docs", redoc_url=None)

    @app.exception_handler(CXError)
    async def api_error(request: Request, e: CXError):
        return problem(request, e)

    @app.exception_handler(RequestValidationError)
    async def bad_request(request: Request, e: RequestValidationError):
        detail = "; ".join(f"{'.'.join(map(str, x['loc']))}: {x['msg']}" for x in e.errors())
        return problem(request, CXError("invalid_request", detail))

    return app
