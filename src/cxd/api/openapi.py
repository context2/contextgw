# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""The FastAPI application: OpenAPI metadata under /cx/v1, and one error shape for every failure."""
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from cxd.core.model import VERSION, CXError


def create_app(lifespan) -> FastAPI:
    app = FastAPI(title="Context Gateway", version=VERSION, lifespan=lifespan,
                  summary="Context provider: permission-aware, guardrailed context for agents.",
                  openapi_url="/cx/v1/openapi.json", docs_url="/cx/v1/docs", redoc_url=None)

    @app.exception_handler(CXError)
    async def api_error(_: Request, e: CXError):
        return JSONResponse(e.body(), status_code=e.status)

    @app.exception_handler(RequestValidationError)
    async def bad_request(_: Request, e: RequestValidationError):
        detail = "; ".join(f"{'.'.join(map(str, x['loc']))}: {x['msg']}" for x in e.errors())
        return await api_error(_, CXError("invalid_request", detail))

    return app
