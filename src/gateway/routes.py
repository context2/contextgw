# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Gateway routes: the chat-completions passthrough to the configured model, and the A2A endpoints."""
import asyncio

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from cx.api.v1.schemas import AugmentRequest
from cx.core.model import CXError
from cx.extensions import a2a
from cx.services.context import Context


def gateway_router(ctx: Context, P) -> APIRouter:
    cfg, api = ctx.cfg, APIRouter()

    @api.post("/v1/chat/completions", include_in_schema=False)
    async def chat(p: P, req: AugmentRequest):
        """Adds context, then forwards to the configured model endpoint, streaming or not."""
        if not cfg.llm_upstream:
            raise CXError("not_found", "chat passthrough is not configured (llm.upstream)")
        out = await asyncio.to_thread(ctx.augment, p, req)
        headers = {"Authorization": f"Bearer {cfg.llm_api_key}"} if cfg.llm_api_key else {}
        client = httpx.AsyncClient(timeout=httpx.Timeout(300, connect=10))
        upstream = await client.send(client.build_request(
            "POST", f"{cfg.llm_upstream.rstrip('/')}/chat/completions", json=out["body"], headers=headers),
            stream=True)

        async def relay():
            async for chunk in upstream.aiter_raw():
                yield chunk
            await upstream.aclose()
            await client.aclose()

        return StreamingResponse(relay(), status_code=upstream.status_code,
                                 media_type=upstream.headers.get("content-type"),
                                 headers={"X-Request-Id": out["request_id"]})

    @api.get("/.well-known/agent-card.json", include_in_schema=False)
    def agent_card(request: Request):
        return a2a.card(str(request.base_url).rstrip("/"))

    @api.post("/a2a", include_in_schema=False)
    def a2a_rpc(p: P, rpc: dict):
        return a2a.handle(ctx, p, rpc)

    return api
