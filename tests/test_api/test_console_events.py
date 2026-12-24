# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Live console updates: publish and replay, tenant isolation, heartbeat, caps and fan-out between replicas."""
import asyncio
import json
import os
import time
from dataclasses import replace
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from contextgw.core.model import ContextgwError, Org, Principal
from contextgw.extensions import console_events as live
from contextgw.gateway.main import build_app

BASE = "/cx/v1/admin/console"


def fake_ctx(orgs=None, hidden=()):
    tenancy = SimpleNamespace(tenant_of=lambda o: (o or "").split("-")[0] or None, hidden=lambda o: o in hidden)
    return SimpleNamespace(tenancy=tenancy, cfg=SimpleNamespace(orgs=orgs or {}, spaces={}))


class Browser:
    """A request that stays connected until told otherwise."""

    def __init__(self):
        self.gone = False

    async def is_disconnected(self):
        return self.gone


def events_in(chunks):
    out = []
    for chunk in chunks:
        if "event: change" in chunk:
            fields = dict(line.split(": ", 1) for line in chunk.strip().split("\n") if not line.startswith(":"))
            out.append({"id": fields.get("id"), **json.loads(fields["data"])})
    return out


async def take(gen, count, timeout=2.0):
    got = []
    async def run():
        async for chunk in gen:
            got.append(chunk)
            if len(got) >= count:
                return
    await asyncio.wait_for(run(), timeout)
    return got


def test_published_events_are_kept_for_replay_and_a_gap_asks_for_everything():
    broker = live.LocalBroker()
    bus = live.Bus(fake_ctx(), broker)
    bus.publish("spaces", "acme")
    bus.publish("agents", "acme")
    first, second = list(broker.ring)
    assert broker.since(first["id"]) == [second]
    assert broker.since(second["id"]) == []
    assert broker.since(first["id"] - 5) is None  # older than the ring: missed events
    assert broker.since(second["id"] + 99) is None  # an id from before a restart


def test_usage_is_sent_at_most_once_per_window_and_the_last_change_still_arrives(monkeypatch):
    monkeypatch.setitem(live.WINDOW, "usage", 0.2)
    broker = live.LocalBroker()
    bus = live.Bus(fake_ctx(), broker)
    for _ in range(5):
        bus.publish("usage", "acme")
    assert [e["topic"] for e in broker.ring] == ["usage"]
    time.sleep(0.4)
    assert [e["topic"] for e in broker.ring] == ["usage", "usage"]  # the trailing one


def test_a_stream_replays_what_it_missed_then_carries_new_changes():
    async def run():
        broker = live.LocalBroker()
        bus = live.Bus(fake_ctx(), broker)
        bus.publish("spaces", "acme")
        seen = broker.last
        bus.publish("agents", "acme")
        stream = bus.open("person", live.Scope(orgs=frozenset({"acme"})))
        gen = live.stream(bus, stream, Browser(), str(seen))
        start = await take(gen, 2)
        assert start[0].startswith(f"retry: {live.RETRY_MS}\n")
        bus.publish("orgs", "acme")
        more = await take(gen, 1)
        await gen.aclose()
        return events_in(start + more), bus

    found, bus = asyncio.run(run())
    assert [e["topic"] for e in found] == ["agents", "orgs"]
    assert found[0]["org"] == "acme" and int(found[1]["id"]) > int(found[0]["id"])
    assert not bus.streams  # closing the stream gave its place back


def test_an_unknown_last_event_id_tells_the_browser_to_refetch_everything():
    async def run():
        bus = live.Bus(fake_ctx(), live.LocalBroker())
        gen = live.stream(bus, bus.open("person", live.Scope(platform=True)), Browser(), "12345")
        got = await take(gen, 2)
        await gen.aclose()
        return events_in(got)

    assert [(e["id"], e["topic"], e["org"]) for e in asyncio.run(run())] == [("12345", "*", None)]


def test_streams_only_carry_their_own_organizations_and_never_name_a_hidden_root():
    tenant = live.Scope(orgs=frozenset({"acme-eu", "u-123"}), above=frozenset({"acme"}), people=frozenset({"ada"}))
    platform = live.Scope(platform=True)
    event = lambda topic, org, **kw: {"topic": topic, "org": org, **kw}  # noqa: E731
    assert tenant.allows(event("spaces", "acme-eu"))
    assert not tenant.allows(event("spaces", "globex"))
    assert not tenant.allows(event("spaces", "acme"))  # a parent's spaces are not this tenant's
    assert tenant.allows(event("plan", "acme")) and tenant.shown(event("plan", "acme")) is None
    assert not tenant.allows(event("jobs", None)) and platform.allows(event("jobs", None))
    assert tenant.allows(event("invites", None, user="ada")) and not tenant.allows(event("invites", None, user="bob"))
    assert not platform.allows(event("invites", None, user="ada"))
    assert tenant.shown(event("orgs", "u-123", mask=True)) is None
    assert platform.shown(event("orgs", "u-123", mask=True)) is None
    assert platform.shown(event("orgs", "globex")) == "globex"


def test_a_stream_drops_events_of_other_tenants():
    async def run():
        bus = live.Bus(fake_ctx(), live.LocalBroker())
        gen = live.stream(bus, bus.open("person", live.Scope(orgs=frozenset({"acme"}))), Browser(), None)
        await take(gen, 1)
        bus.publish("spaces", "globex")
        bus.publish("members", None, "someone-else")
        bus.publish("spaces", "acme")
        got = await take(gen, 1)
        await gen.aclose()
        return events_in(got)

    assert [(e["topic"], e["org"]) for e in asyncio.run(run())] == [("spaces", "acme")]


def test_the_scope_follows_the_callers_organization(ctx):
    ctx.tenancy.put(Org("acme", "Acme"))
    ctx.tenancy.put(Org("acme-eu", "Acme EU", parent="acme"))
    ctx.tenancy.put(Org("globex", "Globex"))
    member = live.scope_of(ctx, Principal("bob", role="member", org="acme-eu"))
    assert not member.platform and "acme-eu" in member.orgs and "globex" not in member.orgs
    assert "acme" in member.above and "acme" not in member.orgs
    admin = live.scope_of(ctx, Principal("ann", role="admin", org="acme"))
    assert {"acme", "acme-eu"} <= admin.orgs and "globex" not in admin.orgs
    assert live.scope_of(ctx, Principal("ops", role="admin")).platform


def test_an_idle_stream_sends_a_heartbeat_comment():
    async def run():
        bus = live.Bus(fake_ctx(), live.LocalBroker())
        gen = live.stream(bus, bus.open("person", live.Scope()), Browser(), None, heartbeat=0.01)
        got = await take(gen, 2)
        await gen.aclose()
        return got

    assert asyncio.run(run())[1] == ": heartbeat\n\n"


def test_a_person_holds_at_most_three_streams_and_stopping_ends_them_all():
    async def run():
        bus = live.Bus(fake_ctx(), live.LocalBroker())
        held = [bus.open("ada", live.Scope()) for _ in range(live.PER_USER)]
        with pytest.raises(ContextgwError) as refused:
            bus.open("ada", live.Scope())
        other = bus.open("bob", live.Scope())
        gen = live.stream(bus, other, Browser(), None)
        await take(gen, 1)
        bus.close()
        rest = [chunk async for chunk in gen]
        return refused.value, held, rest, bus

    refused, held, rest, bus = asyncio.run(run())
    assert refused.code == "rate_limited" and refused.headers["Retry-After"]
    assert rest == [] and len(bus.streams) == len(held)
    with pytest.raises(ContextgwError):
        asyncio.run(_open(bus))  # a stopping gateway opens no new stream


async def _open(bus):
    return bus.open("carol", live.Scope())


def test_a_change_on_one_replica_reaches_a_stream_held_by_another():
    async def run():
        shared = live.LocalBroker()  # the in-process fallback, shared as two replicas would share Valkey
        a, b = live.Bus(fake_ctx(), shared), live.Bus(fake_ctx(), shared)
        gen = live.stream(b, b.open("ada", live.Scope(orgs=frozenset({"acme"}))), Browser(), None)
        await take(gen, 1)
        a.publish("groups", "acme")
        got = await take(gen, 1)
        await gen.aclose()
        return events_in(got)

    assert [e["topic"] for e in asyncio.run(run())] == ["groups"]


@pytest.mark.skipif(not os.getenv("VALKEY_URL"), reason="needs Valkey (VALKEY_URL)")
def test_replicas_share_events_and_replay_through_valkey():
    async def run():
        url = os.environ["VALKEY_URL"]
        one, two = live.ValkeyBroker(url), live.ValkeyBroker(url)  # two processes, one Valkey
        a, b = live.Bus(fake_ctx(), one), live.Bus(fake_ctx(), two)
        gen = live.stream(b, b.open("ada", live.Scope(orgs=frozenset({"acme"}))), Browser(), None)
        await take(gen, 1)
        await asyncio.sleep(0.5)  # the subscription is up
        a.publish("plan", "acme")
        got = events_in(await take(gen, 1, timeout=5))
        await gen.aclose()
        return got, two.since(int(got[0]["id"]) - 1)

    got, replay = asyncio.run(run())
    assert got[0]["topic"] == "plan" and [e["topic"] for e in replay] == ["plan"]


def test_writes_are_announced_and_reads_never_are():
    assert live.topics_of("console_create_token") == ("tokens", "agents")
    assert live.topics_of("console_create_group") == ("groups",)
    assert live.topics_of("console_invite") == ("invites", "members")
    assert live.topics_of("console_set_member")[0] == "members"
    assert "spaces" in live.topics_of("console_upload")
    assert live.topics_of("console_install_job") == ("jobs", "modules")
    assert live.topics_of("control.put_org") == ("orgs",)
    assert "plan" in live.topics_of("control.connect")
    for read in ("console_tokens", "console_groups", "console_orgs", "console_invites", "console_space",
                 "console_usage", "console_agents", "my_tokens", "console_document", "sso_login"):
        assert live.topics_of(read) == (), read


def dist_folder(tmp_path):
    folder = tmp_path / "dist"
    folder.mkdir()
    (folder / "index.html").write_text("<!doctype html><title>console</title>")
    return folder


def app_for(cfg, tmp_path):
    return TestClient(build_app(replace(cfg, console_enabled=True, console_allow_install=False,
                                        console_path=str(dist_folder(tmp_path)))))


def test_a_console_write_publishes_and_the_route_is_for_signed_in_people(cfg, tmp_path, auth, monkeypatch):
    admin = auth("ops-bot", role="admin")
    with app_for(cfg, tmp_path) as c:
        before = live.LOCAL.last
        made = c.post(f"{BASE}/guardrails/templates", headers=admin,
                      json={"title": "Live", "guardrails": ["secrets-redaction"]})
        assert made.status_code == 200
        assert any(e["topic"] == "guardrails" for e in live.LOCAL.ring if e["id"] > (before or 0))
        assert c.get(f"{BASE}/events", headers=auth("dev-assistant", groups=["engineering"])).status_code == 403
        monkeypatch.setattr(live, "PER_USER", 0)
        refused = c.get(f"{BASE}/events", headers=admin)
        assert refused.status_code == 429 and refused.headers["retry-after"] == "30"
    assert live.HEADERS["Cache-Control"] == "no-cache, no-transform" and live.HEADERS["X-Accel-Buffering"] == "no"
