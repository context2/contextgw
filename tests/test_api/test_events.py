# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Optional NATS events: pushed changes, the audit stream, and graceful absence."""
import asyncio
import json
import os
import time
import uuid
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from contextgw.gateway.main import build_app
from contextgw.providers.events import AUDIT, INGEST, apply, cloudevent

from ..conftest import DEV, SECURITY


def msg(**data):
    return json.dumps(data).encode()


def test_upsert_and_delete_through_events(ctx):
    doc = {"space_id": "engineering", "document_id": "pager", "content": "# Pager\nescalate to the duty manager",
           "acl": {"read": ["group:security"]}}
    assert apply(ctx, msg(op="upsert", **doc)) == {"chunks": 1}
    assert ctx.search(SECURITY, {"query": "duty manager"})["results"][0]["metadata"]["source"] == "nats"
    assert ctx.search(DEV, {"query": "duty manager"})["results"] == []  # pushed ACLs are enforced
    assert apply(ctx, msg(op="delete", space_id="engineering", document_id="pager")) == {"deleted": True}
    assert ctx.search(SECURITY, {"query": "duty manager"})["results"] == []


@pytest.mark.parametrize("payload", [b"not json", msg(op="upsert", space_id="nope", document_id="x", content="y"),
                                     msg(op="rename", space_id="company"), msg(space_id="company", document_id="x")])
def test_bad_messages_get_an_error_reply(ctx, payload):
    assert apply(ctx, payload)["error"]["code"] == "invalid_request"


def test_structured_cloudevents_are_unwrapped(ctx):
    event = {"specversion": "1.0", "type": "com.example.wiki.page.updated", "source": "/wiki", "id": "e1",
             "datacontenttype": "application/json",
             "data": {"op": "upsert", "space_id": "company", "document_id": "ce-doc", "content": "# Parking\nlot B"}}
    assert apply(ctx, json.dumps(event).encode()) == {"chunks": 1}


def test_audit_records_carry_cloudevents_attributes():
    line = {"ts": "2026-11-19T10:00:00.000+00:00", "request_id": "req_1", "op": "search", "agent": "a"}
    assert cloudevent(line) == {"ce-specversion": "1.0", "ce-type": "cx.audit", "ce-source": "/cx", "ce-id": "req_1",
                                "ce-time": line["ts"], "ce-subject": "search", "content-type": "application/json"}


def test_audit_hook_receives_every_record(ctx):
    seen = []
    ctx.on_audit = seen.append
    ctx.search(DEV, {"query": "deploy"})
    assert seen and seen[-1]["op"] == "search" and seen[-1]["agent"] == "dev-assistant"


def test_unreachable_nats_does_not_stop_the_service(cfg, auth):
    with TestClient(build_app(replace(cfg, nats="nats://127.0.0.1:1"))) as client:
        assert client.get("/cx/v1/spaces", headers=auth("random-bot")).status_code == 200
        assert client.get("/cx/v1/health").json()["components"]["events"] == "connecting"


@pytest.mark.skipif(not os.environ.get("NATS_URL"), reason="set NATS_URL to a running NATS server")
def test_live_nats_roundtrip(cfg, auth):
    import nats

    url = os.environ["NATS_URL"]
    doc_id = f"doc-{uuid.uuid4().hex[:6]}"

    async def scenario():
        nc = await nats.connect(url)
        audit = await nc.subscribe(AUDIT)
        reply = await nc.request(INGEST, msg(op="upsert", space_id="company", document_id=doc_id,
                                             content="# Lunch\nlunch is served at noon"), timeout=5)
        await nc.flush()
        return nc, audit, json.loads(reply.data)

    with TestClient(build_app(replace(cfg, nats=url))) as client:
        for _ in range(100):
            if client.get("/cx/v1/health").json()["components"].get("events") == "connected":
                break
            time.sleep(0.05)
        loop = asyncio.new_event_loop()
        nc, audit, reply = loop.run_until_complete(scenario())
        assert reply == {"chunks": 1}
        hits = client.post("/cx/v1/search", json={"query": "lunch noon"}, headers=auth("random-bot")).json()
        assert hits["results"][0]["document_id"] == doc_id
        record = loop.run_until_complete(audit.next_msg(timeout=5))
        line = json.loads(record.data)
        assert line["op"] == "search"
        assert record.headers["ce-specversion"] == "1.0" and record.headers["ce-type"] == "cx.audit"
        assert record.headers["ce-id"] == line["request_id"] and record.headers["ce-time"] == line["ts"]
        loop.run_until_complete(nc.drain())
