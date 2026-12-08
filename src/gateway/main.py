# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Gateway entrypoint: one `Context` behind REST (/cx/v1), MCP (/mcp), A2A (/a2a) and the chat passthrough."""
import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI

import cx.extensions.telemetry as telemetry
from cx.api.mcp import build_mcp, protect
from cx.api.openapi import create_app
from cx.api.v1.dependencies import caller
from cx.api.v1.routes import rest_router
from cx.core.config import Config
from cx.db.crud import open_store
from cx.gateway.routes import gateway_router
from cx.services.context import Context
from cx.services.retrieval.models import load_embedder

log = logging.getLogger("cx")


def build_app(cfg: Config) -> FastAPI:
    from cx.extensions import marketplace
    marketplace.verify()  # installed modules this version of cx does not fit are never loaded
    if cfg.console_enabled:  # settings saved in the console replace the starting ones, before anything is built
        from cx.extensions import console
        console.preload(cfg)
    embedder = load_embedder(cfg)
    store = open_store(cfg, embedder and embedder.dimensions)
    ctx = Context(cfg, store, embedder)
    ctx.pipeline.sync()
    telemetry.setup(cfg.otlp_endpoint)
    mcp_app = build_mcp(ctx).http_app(path="/mcp", stateless_http=True, json_response=True)

    async def resync_forever() -> None:
        while True:  # the interval is read each time, so a change in the console applies without a restart
            await asyncio.sleep(cfg.sync_interval or 5)
            if not cfg.sync_interval:
                continue
            try:
                if written := await asyncio.to_thread(ctx.pipeline.sync):
                    log.info("sync indexed %d chunks", written)
            except Exception:
                log.exception("background sync failed")

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        async with mcp_app.lifespan(app):
            worker = asyncio.create_task(resync_forever()) if cfg.sync_interval > 0 or cfg.console_enabled else None
            events = None  # NATS, when configured; connecting runs in the background so startup never waits
            connecting = None
            if cfg.nats:
                from cx.providers.events import NatsEvents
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
    if cfg.console_enabled:  # the web console module: admin endpoints and the UI at /console
        from cx.extensions import console
        console.mount(app, ctx, P)
    # Mounted last so REST routes match first; the MCP app serves /mcp.
    app.mount("/", protect(mcp_app, cfg))
    telemetry.propagate(app)  # W3C Trace Context: spans join the caller's trace
    return app
