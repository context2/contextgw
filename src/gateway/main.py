# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Gateway entrypoint: one `Context` behind REST (/cx/v1), MCP (/mcp), A2A (/a2a) and the chat passthrough."""
import asyncio
import logging
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager, contextmanager, suppress
from pathlib import Path

from fastapi import FastAPI

import contextgw.extensions.telemetry as telemetry
from contextgw.api.mcp import build_mcp, protect
from contextgw.api.openapi import create_app
from contextgw.api.v1.dependencies import caller
from contextgw.api.v1.routes import rest_router
from contextgw.core.config import Config, console_prefix, console_url
from contextgw.db.crud import open_store
from contextgw.extensions import metrics
from contextgw.gateway.routes import gateway_router
from contextgw.providers import keys, retention
from contextgw.services.context import Context
from contextgw.services.retrieval.models import load_embedder, load_reranker

log = logging.getLogger("contextgw")


@contextmanager
def phase(name: str):
    """Log how long one startup step took, so a slow start shows where its time went."""
    began = time.monotonic()
    yield
    log.info("startup: %s %.2fs", name, time.monotonic() - began)


def build_app(cfg: Config) -> FastAPI:
    with phase("module check"):
        from contextgw.extensions import marketplace
        if marketplace.verify():  # installed modules this version of contextgw does not fit are never loaded
            marketplace.heal(cfg)  # so update them to versions that fit, before anything loads them
    if cfg.console_enabled:  # settings saved in the console replace the starting ones, before anything is built
        with phase("console settings"):
            from contextgw.extensions import console
            console.preload(cfg)
    # both models load at once; one that fails to load leaves keyword search, or no reranking, never a failed start
    with ThreadPoolExecutor(1, thread_name_prefix="model") as models, phase("models"):
        reranker = models.submit(load_reranker, cfg, soft=True)
        embedder = load_embedder(cfg, soft=True)
        reranker.result()
    with phase("store"):  # with the console, a new vector size rebuilds the collection, then re-embedding refills it
        store = open_store(cfg, embedder and embedder.dimensions, replace_mismatch=cfg.console_enabled)
    with phase("context"):
        ctx = Context(cfg, store, embedder, reranker)
    if cfg.jwks and "://" not in cfg.jwks and Path(cfg.jwks).exists():  # the signing key's age shows in health
        ctx.components["signing key"] = lambda: keys.state(Path(cfg.jwks).parent)
    telemetry.setup(cfg.otlp_endpoint)
    if cfg.console_enabled:  # the console's Overview shows each service the gateway relies on, timed
        from contextgw.services import dependencies
        ctx.dependencies = dependencies.Dependencies()
        dependencies.register(ctx.dependencies, ctx)
    mcp_app = build_mcp(ctx).http_app(path="/mcp", stateless_http=True, json_response=True)

    async def warm() -> None:
        if embedder:  # the first search should not pay for loading the model
            with suppress(Exception):
                await asyncio.to_thread(ctx._embed, "warm up", query=True)
        try:  # a failure leaves the load to the first request that needs it, which then reports it
            await asyncio.to_thread(ctx.preload)
        except Exception:
            log.exception("deferred loads failed; the first request that needs one reads it")

    async def resync_forever() -> None:
        if cfg.startup_sync == "background":
            try:
                if written := await asyncio.to_thread(ctx.pipeline.sync):
                    log.info("startup sync indexed %d chunks", written)
            except Exception:
                log.exception("startup sync failed")
        while True:  # the interval is read each time, so a change in the console applies without a restart
            await asyncio.sleep(cfg.sync_interval or 5)
            if not cfg.sync_interval:
                continue
            try:
                if written := await asyncio.to_thread(ctx.pipeline.sync):
                    log.info("sync indexed %d chunks", written)
            except Exception:
                log.exception("background sync failed")

    async def check_forever() -> None:
        from contextgw.services.dependencies import INTERVAL
        while True:  # the first round at once, so the console has something to show
            try:
                await asyncio.to_thread(ctx.dependencies.check)
            except Exception:
                log.exception("dependency checks failed")
            await asyncio.sleep(INTERVAL)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        async with mcp_app.lifespan(app):
            worker = asyncio.create_task(resync_forever()) if cfg.sync_interval > 0 or cfg.console_enabled else None
            warming = asyncio.create_task(warm())
            retaining = asyncio.create_task(retention.forever(ctx))
            events = None  # NATS, when configured; connecting runs in the background so startup never waits
            connecting = None
            if cfg.nats:
                from contextgw.providers.events import NatsEvents
                events = NatsEvents(ctx, cfg.nats)
                connecting = asyncio.create_task(events.start())
            checking = asyncio.create_task(check_forever()) if ctx.dependencies else None
            yield
            if checking:
                checking.cancel()
            if connecting and not connecting.done():
                connecting.cancel()
            elif events:
                await events.stop()
            warming.cancel()
            retaining.cancel()
            if worker:
                worker.cancel()
                with suppress(asyncio.CancelledError):
                    await worker

    app = create_app(lifespan, cfg)
    P = caller(cfg, ctx)
    app.include_router(rest_router(ctx, P))
    app.include_router(gateway_router(ctx, P))
    metrics.mount(app, ctx, P)  # when metrics.enabled is set
    if cfg.control_issuer:  # a control plane may manage this gateway: its adapter API exists only when one is set
        from contextgw.tenancy import control
        control.mount(app, ctx)
    if cfg.console_enabled:  # the web console module: admin endpoints and the UI at console.base
        from contextgw.extensions import console
        console.mount(app, ctx, P)
        if cfg.control_console_host and console_prefix(cfg):  # the console on its own host: / goes to it
            from contextgw.tenancy.control import ConsoleHost
            app.add_middleware(ConsoleHost, host=cfg.control_console_host, home=console_url(cfg))
    # Mounted last so REST routes match first; the MCP app serves /mcp, and a console at the root every other page.
    root = protect(mcp_app, cfg)
    at_root = getattr(app.state, "console_root", None)
    app.mount("/", at_root(root) if at_root else root)
    telemetry.propagate(app)  # W3C Trace Context: spans join the caller's trace
    if cfg.startup_sync == "wait" or not (cfg.sync_interval > 0 or cfg.console_enabled):
        with phase("startup sync"):
            ctx.pipeline.sync()  # after the console has applied its spaces, so removed ones are not indexed again
    return app
