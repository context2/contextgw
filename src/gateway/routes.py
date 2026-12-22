# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Gateway routes: the chat-completions passthrough, the A2A endpoints and RFC 9728 resource metadata."""
import asyncio
from pathlib import Path

import httpx
from fastapi import APIRouter, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse, Response, StreamingResponse
from starlette.background import BackgroundTask

from contextgw.api.v1.schemas import AugmentRequest
from contextgw.core.model import ContextgwError
from contextgw.extensions import a2a
from contextgw.guardrails import output
from contextgw.providers import keys
from contextgw.services.context import Context


def gateway_router(ctx: Context, P) -> APIRouter:
    cfg = ctx.cfg
    api = APIRouter()

    @api.post("/v1/chat/completions", include_in_schema=False)
    async def chat(p: P, req: AugmentRequest):
        """Adds context, then forwards to the configured model endpoint, streaming or not."""
        if not cfg.llm_upstream:
            raise ContextgwError("not_found", "chat passthrough is not configured (llm.upstream)")
        out = await asyncio.to_thread(ctx.augment, p, req)
        headers = {"Authorization": f"Bearer {cfg.llm_api_key}"} if cfg.llm_api_key else {}
        client = httpx.AsyncClient(timeout=httpx.Timeout(300, connect=10))
        try:
            upstream = await client.send(client.build_request(
                "POST", f"{cfg.llm_upstream.rstrip('/')}/chat/completions", json=out["body"], headers=headers),
                stream=True)
        except BaseException:
            await client.aclose()  # the provider never answered: nothing streams, so close it here
            raise

        kind = upstream.headers.get("content-type")
        sent = {"X-Request-Id": out["request_id"]}
        if cfg.llm_guard_output:
            try:
                raw = await upstream.aread()
            finally:
                await upstream.aclose()
                await client.aclose()
            body, flags = await asyncio.to_thread(output.reply, ctx, p, out, raw)
            if flags:
                sent["X-CX-Flags"] = ",".join(flags)
            return Response(body, status_code=upstream.status_code, media_type=kind, headers=sent)

        async def relay():
            try:  # closed however the stream ends, including the caller hanging up mid-answer
                async for chunk in upstream.aiter_raw():
                    yield chunk
            finally:
                await upstream.aclose()
                await client.aclose()

        async def close() -> None:
            await upstream.aclose()
            await client.aclose()

        # the background task also runs when the caller leaves before the stream starts
        return StreamingResponse(relay(), status_code=upstream.status_code, media_type=kind, headers=sent,
                                 background=BackgroundTask(close))

    if cfg.expose_discovery:
        @api.get("/.well-known/agent-card.json", include_in_schema=False)
        def agent_card(request: Request):
            return a2a.card(str(request.base_url).rstrip("/"))

    @api.post("/a2a", include_in_schema=False)
    async def a2a_rpc(p: P, request: Request):
        reply = await run_in_threadpool(a2a.handle_raw, ctx, p, await request.body())
        return JSONResponse(reply) if reply is not None else Response(status_code=204)

    if cfg.expose_discovery:
        @api.get("/.well-known/context-provider", include_in_schema=False)
        def discovery():
            """Discovery (an RFC 8615 well-known URI): public, and enough to find everything else."""
            caps = ctx.describe()
            return {k: caps[k] for k in ("provider", "rest_base", "bindings", "endpoints")}

    @api.get("/.well-known/jwks.json", include_in_schema=False)
    def jwks():
        """The gateway's public signing keys, for an AI gateway in front to verify tokens with."""
        return JSONResponse(keys.public(Path(cfg.jwks).parent), headers={"Cache-Control": "public, max-age=300"})

    @api.get("/.well-known/oauth-protected-resource", include_in_schema=False)
    @api.get("/.well-known/oauth-protected-resource/{path:path}", include_in_schema=False)
    def resource_metadata(request: Request, path: str = ""):
        """RFC 9728 protected resource metadata: which authorization server issues tokens for this resource."""
        base = (cfg.resource or str(request.base_url)).rstrip("/")
        server = base if cfg.console_enabled else cfg.issuer  # the console makes the gateway one
        found = {"resource": f"{base}/{path}".rstrip("/"), "authorization_servers": [server],
                 "bearer_methods_supported": ["header"], "resource_name": "Context Gateway"}
        return {**found, "resource_documentation": f"{base}/cx/v1/docs"} if cfg.expose_docs else found

    return api
