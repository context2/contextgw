# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Bind first: the port answers health probes at once while the gateway is built in a thread, then serves it all."""
import asyncio
import logging
import threading
import time
from collections.abc import Callable
from contextlib import suppress

log = logging.getLogger("contextgw")

LIVE = "/cx/v1/health/live"
READY = "/cx/v1/health/ready"
STARTING = "The gateway is starting. Try again in a moment."


async def _reply(send, status: int, body: bytes, kind: bytes, retry: bool = False) -> None:
    headers = [(b"content-type", kind), (b"content-length", str(len(body)).encode())]
    await send({"type": "http.response.start", "status": status,
                "headers": headers + ([(b"retry-after", b"5")] if retry else [])})
    await send({"type": "http.response.body", "body": body})


class Starting:
    """An ASGI app that builds the real one in a thread after the port is open, then hands every request to it."""

    def __init__(self, build: Callable[[], Callable], on_failure: Callable[[], None] = lambda: None):
        self.build = build
        self.on_failure = on_failure  # e.g. stop the server, so the process exits and is restarted
        self.app: Callable | None = None  # set once built and its lifespan has started: from then on it serves all
        self.failed = False
        self._inbox: asyncio.Queue = asyncio.Queue()
        self._replies: asyncio.Queue = asyncio.Queue()
        self._lifespan: asyncio.Task | None = None

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] == "lifespan":
            return await self._run(scope, receive, send)
        if self.app is not None:
            return await self.app(scope, receive, send)
        if scope["type"] == "websocket":
            return await send({"type": "websocket.close", "code": 1013})  # 1013: try again later
        if scope["path"] == LIVE:
            return await _reply(send, 200, b'{"status":"ok"}', b"application/json")
        if scope["path"] == READY:
            return await _reply(send, 503, b'{"status":"starting"}', b"application/json")
        await _reply(send, 503, STARTING.encode(), b"text/plain; charset=utf-8", retry=True)

    async def _run(self, scope, receive, send) -> None:
        await receive()  # lifespan.startup: answered at once, so the server binds before anything slow runs
        starting = asyncio.create_task(self._start(scope))
        await send({"type": "lifespan.startup.complete"})
        await receive()  # lifespan.shutdown
        starting.cancel()
        with suppress(asyncio.CancelledError):
            await starting
        if self._lifespan:
            with suppress(Exception):
                await self._step({"type": "lifespan.shutdown"})
            with suppress(Exception):
                await self._lifespan
        await send({"type": "lifespan.shutdown.complete"})

    async def _start(self, scope) -> None:
        began = time.monotonic()
        log.info("listening; building the gateway")
        try:
            app = await self._built()
            log.info("startup: build_app %.2fs", time.monotonic() - began)
            lifespan_began = time.monotonic()
            self._lifespan = asyncio.create_task(app(scope, self._inbox.get, self._replies.put))
            reply = await self._step({"type": "lifespan.startup"})
            if reply["type"] != "lifespan.startup.complete":
                raise RuntimeError(reply.get("message") or "the gateway did not start")
            log.info("startup: lifespan %.2fs", time.monotonic() - lifespan_began)
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("the gateway could not start")
            self.failed = True
            self.on_failure()
            return
        self.app = app
        log.info("ready in %.2fs after listening", time.monotonic() - began)

    async def _built(self) -> Callable:
        """`build()` in a daemon thread, so stopping while it runs never waits for it."""
        loop = asyncio.get_running_loop()
        done: asyncio.Future = loop.create_future()

        def settle(outcome, error: bool) -> None:
            if not done.done():
                done.set_exception(outcome) if error else done.set_result(outcome)

        def run() -> None:
            try:
                outcome, error = self.build(), False
            except Exception as e:
                outcome, error = e, True
            with suppress(RuntimeError):  # the loop is closed: the server stopped while building
                loop.call_soon_threadsafe(settle, outcome, error)

        threading.Thread(target=run, name="gateway-build", daemon=True).start()
        return await done

    async def _step(self, message: dict) -> dict:
        """Send one lifespan message to the app and wait for its answer, or for its lifespan to end."""
        await self._inbox.put(message)
        answer = asyncio.ensure_future(self._replies.get())
        await asyncio.wait({answer, self._lifespan}, return_when=asyncio.FIRST_COMPLETED)
        if answer.done():
            return answer.result()
        answer.cancel()
        self._lifespan.result()  # raises what ended it
        raise RuntimeError("the gateway's lifespan ended before it answered")
