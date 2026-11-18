# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Optional NATS integration (`nats` extra); without a configured url it is simply off.

  cx.ingest  other systems push changes: {"op": "upsert" | "delete", "space_id", "document_id", ...}
  cx.audit   every audit record is published as JSON, for SIEMs and dashboards

NATS is a trusted connector, like the knowledge folders: publish rights on `cx.ingest`
are granted through NATS credentials, so messages carry no caller token.
"""
from __future__ import annotations

import asyncio
import json
import logging

from pydantic import ValidationError

from cxd.api.v1.schemas import IngestRequest
from cxd.core.model import CXError
from cxd.services.context import Context

INGEST, AUDIT = "cx.ingest", "cx.audit"
log = logging.getLogger("cx")


def apply(ctx: Context, payload: bytes) -> dict:
    """Apply one pushed change and return the reply body."""
    try:
        data = json.loads(payload)
        space_id, op = data.get("space_id"), data.pop("op", "upsert")
        if space_id not in ctx.cfg.spaces:
            raise CXError("invalid_request", f"unknown space '{space_id}'")
        if op == "delete":
            return {"deleted": ctx.store.delete_document(space_id, data["document_id"]) > 0}
        if op != "upsert":
            raise CXError("invalid_request", f"unknown op '{op}'")
        return {"chunks": ctx.pipeline.push(IngestRequest.model_validate(data), source="nats")}
    except CXError as e:
        return e.body()
    except (ValueError, KeyError, ValidationError) as e:
        return CXError("invalid_request", str(e)).body()


class NatsEvents:
    def __init__(self, ctx: Context, url: str):
        self.ctx, self.url, self.nc, self.ready = ctx, url, None, False
        ctx.components["events"] = lambda: "connected" if self.ready and self.nc.is_connected else "connecting"

    async def start(self) -> None:
        """Connects, retrying forever; run it as a task so startup never waits on NATS."""
        import nats

        async def on_error(e: Exception) -> None:
            log.warning("NATS %s: %s", self.url, e)

        self.nc = await nats.connect(self.url, name="cx", connect_timeout=2, reconnect_time_wait=2,
                                     max_reconnect_attempts=-1, error_cb=on_error)
        loop = asyncio.get_running_loop()
        await self.nc.subscribe(INGEST, queue="cx", cb=self._on_ingest)
        # Audit records are written from worker threads; hand them to the event loop.
        self.ctx.on_audit = lambda line: asyncio.run_coroutine_threadsafe(
            self.nc.publish(AUDIT, json.dumps(line).encode()), loop)
        await self.nc.flush()
        self.ready = True
        log.info("NATS connected: %s", self.url)

    async def _on_ingest(self, msg) -> None:
        result = await asyncio.to_thread(apply, self.ctx, msg.data)
        if msg.reply:
            await msg.respond(json.dumps(result).encode())

    async def stop(self) -> None:
        self.ctx.on_audit = None
        if self.nc:
            await self.nc.drain()
