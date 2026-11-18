# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Gateway entrypoint: one `Context` behind REST at /cx/v1, MCP at /mcp, A2A at /a2a, and an optional
chat-completions passthrough at /v1/chat/completions that adds context before the model.
"""
import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI

import cxd.core.logging as telemetry
from cxd.api.mcp import build_mcp
from cxd.api.openapi import create_app
from cxd.api.v1.dependencies import caller
from cxd.api.v1.routes import rest_router
from cxd.core.config import Config
from cxd.db.crud import open_store
from cxd.gateway.routes import gateway_router
from cxd.services.context import Context
from cxd.services.retrieval.embed import load_embedder

log = logging.getLogger("cx")


def build_app(cfg: Config) -> FastAPI:
    embedder = load_embedder(cfg)
    store = open_store(cfg, embedder and embedder.dimensions)
    ctx = Context(cfg, store, embedder)
    ctx.pipeline.sync()
    telemetry.setup(cfg.otlp_endpoint)
    mcp_app = build_mcp(ctx).http_app(path="/mcp", stateless_http=True, json_response=True)

    async def resync_forever() -> None:
        while True:
            await asyncio.sleep(cfg.sync_interval)
            try:
                if written := await asyncio.to_thread(ctx.pipeline.sync):
                    log.info("sync indexed %d chunks", written)
            except Exception:
                log.exception("background sync failed")

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        async with mcp_app.lifespan(app):
            worker = asyncio.create_task(resync_forever()) if cfg.sync_interval > 0 else None
            events, connecting = None, None
            if cfg.nats:
                from cxd.api.events import NatsEvents
                events = NatsEvents(ctx, cfg.nats)
                connecting = asyncio.create_task(events.start())
            yield
            if connecting and not connecting.done():
                connecting.cancel()
            elif events:
                await events.stop()
            if worker:
                worker.cancel()
                with suppress(asyncio.CancelledError):
                    await worker

    app = create_app(lifespan)
    P = caller(cfg)
    app.include_router(rest_router(ctx, P))
    app.include_router(gateway_router(ctx, P))
    # Mounted last so REST routes match first; the MCP app serves /mcp.
    app.mount("/", mcp_app)
    return app
