# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Optional NATS (`nats` extra): `cx.ingest` takes pushed changes ({"op": "upsert" | "delete", "space_id", ...}),
`cx.audit` publishes every audit record. Both speak CloudEvents 1.0 over the NATS protocol binding: audit records go
out in binary mode (`ce-*` headers, the record as data), and ingest accepts plain JSON, binary or structured mode.
NATS credentials grant publish rights, so messages carry no caller token."""

import asyncio
import json
import logging

from pydantic import ValidationError

from contextgw.api.v1.schemas import IngestRequest
from contextgw.core.model import ContextgwError
from contextgw.services.context import Context

INGEST, AUDIT = "cx.ingest", "cx.audit"
log = logging.getLogger("contextgw")


def cloudevent(line: dict) -> dict[str, str]:
    """CloudEvents 1.0 binary-mode attributes for one audit record, as NATS headers."""
    return {"ce-specversion": "1.0", "ce-type": "cx.audit", "ce-source": "/cx", "ce-id": line["request_id"],
            "ce-time": line["ts"], "ce-subject": line["op"], "content-type": "application/json"}


def apply(ctx: Context, payload: bytes) -> dict:
    """Apply one pushed change and return the reply body. A structured-mode CloudEvent is unwrapped to its data."""
    try:
        data = json.loads(payload)
        if isinstance(data, dict) and data.get("specversion") == "1.0" and isinstance(data.get("data"), dict):
            data = data["data"]
        space_id, op = data.get("space_id"), data.pop("op", "upsert")
        if space_id not in ctx.cfg.spaces:
            raise ContextgwError("invalid_request", f"unknown space '{space_id}'")
        if op == "delete":
            with ctx.pipeline.lock:
                deleted = ctx.store.delete_document(space_id, data["document_id"]) > 0
            ctx.pipeline.changed()  # cached results must not keep serving the deleted document
            return {"deleted": deleted}
        if op != "upsert":
            raise ContextgwError("invalid_request", f"unknown op '{op}'")
        return {"chunks": ctx.pipeline.push(IngestRequest.model_validate(data), source="nats")}
    except ContextgwError as e:
        return e.body()
    except (ValueError, KeyError, ValidationError) as e:
        return ContextgwError("invalid_request", str(e)).body()


class NatsEvents:
    def __init__(self, ctx: Context, url: str):
        self.ctx = ctx
        self.url = url
        self.nc = None  # the NATS connection, once made
        self.ready = False
        ctx.components["events"] = lambda: "connected" if self.ready and self.nc.is_connected else "connecting"
        self.loop: asyncio.AbstractEventLoop | None = None
        if ctx.dependencies is not None:
            from contextgw.services.dependencies import TIMEOUT, Probe, Unhealthy, target

            def round_trip() -> None:  # a PING and its PONG through the server, from a check thread
                if not (self.ready and self.nc.is_connected and self.loop):
                    raise Unhealthy("connecting")
                asyncio.run_coroutine_threadsafe(self.nc.flush(timeout=TIMEOUT), self.loop).result(TIMEOUT + 1)
            ctx.dependencies.add(Probe("nats", "NATS", "Events", target(url), round_trip, 25))

    async def start(self) -> None:
        """Connects, retrying forever; run it as a task so startup never waits on NATS."""
        import nats

        async def on_error(e: Exception) -> None:
            log.warning("NATS %s: %s", self.url, e)

        self.nc = await nats.connect(self.url, name="contextgw", connect_timeout=2, reconnect_time_wait=2,
                                     max_reconnect_attempts=-1, error_cb=on_error)
        loop = self.loop = asyncio.get_running_loop()
        await self.nc.subscribe(INGEST, queue="contextgw", cb=self._on_ingest)
        # Audit records are written from worker threads; hand them to the event loop.
        self.ctx.on_audit = lambda line: asyncio.run_coroutine_threadsafe(
            self.nc.publish(AUDIT, json.dumps(line).encode(), headers=cloudevent(line)), loop)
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
