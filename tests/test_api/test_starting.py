# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The gateway listens at once: live answers, ready says starting until the app is built, then all routes serve."""
import asyncio
import threading
import time

from fastapi.testclient import TestClient

from contextgw.api.v1.routes import reused
from contextgw.gateway.main import build_app
from contextgw.gateway.starting import Starting


def wait_until_ready(client: TestClient):
    for _ in range(200):
        if (ready := client.get("/cx/v1/health/ready")).status_code != 503 or ready.json().get("status") != "starting":
            return ready
        time.sleep(0.05)
    raise AssertionError("never became ready")


def test_live_at_once_and_not_ready_until_built(cfg):
    gate = threading.Event()

    def build():
        gate.wait(10)
        return build_app(cfg)

    with TestClient(Starting(build)) as c:
        assert c.get("/cx/v1/health/live").json() == {"status": "ok"}
        ready = c.get("/cx/v1/health/ready")
        assert ready.status_code == 503 and ready.json() == {"status": "starting"}
        other = c.get("/cx/v1/spaces")
        assert other.status_code == 503 and other.headers["retry-after"] == "5"
        assert other.text == "The gateway is starting. Try again in a moment."
        gate.set()
        ready = wait_until_ready(c)
        assert ready.status_code == 200 and ready.json()["status"] == "ok"
        paths = c.get("/cx/v1/openapi.json").json()["paths"]
        assert {"/cx/v1/search", "/cx/v1/spaces"} <= set(paths)  # the same routes as a gateway built up front
        assert c.get("/cx/v1/spaces").status_code == 401  # served by the gateway now, which wants a token


def test_a_gateway_that_cannot_be_built_stops_the_server():
    stopped = threading.Event()

    def build():
        raise RuntimeError("no database")

    starting = Starting(build, on_failure=stopped.set)
    with TestClient(starting) as c:
        assert stopped.wait(5) and starting.failed
        assert c.get("/cx/v1/health/ready").status_code == 503 and c.get("/cx/v1/health/live").status_code == 200


def test_readiness_checks_run_once_per_window_and_are_shared():
    calls = []

    def check():
        calls.append(1)
        time.sleep(0.1)
        return {"components": {"postgres": "ok" if len(calls) == 1 else "unavailable"}}

    async def probe():
        get = reused(check, ttl=0.3)
        together = await asyncio.gather(*(get() for _ in range(5)))  # callers during one round share it
        assert len(calls) == 1 and all(body is together[0] for body in together)
        assert (await get())["components"]["postgres"] == "ok" and len(calls) == 1  # within the window: reused
        await asyncio.sleep(0.35)
        assert (await get())["components"]["postgres"] == "unavailable" and len(calls) == 2  # a new round after it
    asyncio.run(probe())
