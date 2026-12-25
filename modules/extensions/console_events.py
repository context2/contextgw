# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Live console updates: `change` events over server-sent events, shared by replicas through Valkey when it is set."""
import asyncio
import functools
import itertools
import json
import logging
import threading
import time
import weakref
from collections import deque
from dataclasses import dataclass, field
from typing import Annotated

from fastapi import FastAPI, Header, Request
from fastapi.responses import StreamingResponse

from contextgw.core.model import ROOT, ContextgwError, lineage
from contextgw.guardrails.identity import is_admin

log = logging.getLogger("contextgw")

PATH = "/cx/v1/admin/console/events"
PREFIX = "contextgw:console:events"  # Valkey keys: the sequence, the replay ring and one channel per tenant
RING = 256  # events kept for a reconnecting browser to catch up on
HEARTBEAT = 15.0  # seconds between comment lines, so proxies keep an idle stream open
RETRY_MS = 3000  # what the browser waits before it reconnects
RESCOPE = 30.0  # seconds before a stream reads again which organizations its caller may see
PER_USER = 3  # open streams per person, about one per tab
PER_PROCESS = 256
QUEUE = 128  # events waiting for one slow stream; past that it is told to refetch everything
WINDOW = {"usage": 5.0, "documents": 1.0, "sync": 1.0}  # seconds: at most one event per topic and org in that time
HEADERS = {"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no", "Connection": "keep-alive"}
CLOSE = object()  # tells a stream the server is stopping
BUSES: "weakref.WeakSet[Bus]" = weakref.WeakSet()


def frame(event: dict, org: str | None) -> str:
    """One `change` event as the wire carries it: ids only, the browser refetches what it shows."""
    body = {"topic": event["topic"], "org": org, "ts": event["ts"]}
    return f"id: {event['id']}\nevent: change\ndata: {json.dumps(body, separators=(',', ':'))}\n\n"


def reset(last: int | str | None) -> str:
    """Told when events may have been missed: every view refetches; the id stays the last one the browser had."""
    body = json.dumps({"topic": "*", "org": None, "ts": int(time.time() * 1000)}, separators=(",", ":"))
    return (f"id: {last}\n" if last else "") + f"event: change\ndata: {body}\n\n"


# Brokers: how events reach every replica

class LocalBroker:
    """The in-process fallback: every bus in this process shares it; ids start from the clock so restarts move on."""

    def __init__(self):
        self.lock = threading.Lock()
        self.seq = itertools.count(int(time.time() * 1000))
        self.ring: deque[dict] = deque(maxlen=RING)
        self.last: int | None = None
        self.buses: weakref.WeakSet = weakref.WeakSet()

    def attach(self, bus: "Bus") -> None:
        self.buses.add(bus)

    def publish(self, event: dict) -> None:
        with self.lock:
            event = {**event, "id": next(self.seq)}
            self.ring.append(event)
            self.last = event["id"]
        for bus in list(self.buses):
            bus.deliver(event)

    def since(self, last: int) -> list[dict] | None:
        """The events after `last`, or none when some of them are gone or `last` is not one of ours."""
        with self.lock:
            return _after(list(self.ring), self.last, last)


def _after(ring: list[dict], newest: int | None, last: int) -> list[dict] | None:
    if newest is not None and last == newest:
        return []
    if not ring or last < ring[0]["id"] - 1 or last > ring[-1]["id"]:
        return None
    return [e for e in ring if e["id"] > last]


class ValkeyBroker:
    """Shared through Valkey: one id sequence, a replay ring every replica reads, a channel per tenant."""

    def __init__(self, url: str):
        import redis

        url = url.replace("valkey://", "redis://", 1)
        self.db = redis.Redis.from_url(url, socket_timeout=2, socket_connect_timeout=2)
        self.url, self.buses, self.lock = url, weakref.WeakSet(), threading.Lock()
        self.listener: threading.Thread | None = None
        self.down_until = 0.0  # after a failure Valkey is skipped for a while, so writes never wait on it
        self.local = LocalBroker()  # while Valkey is down, this replica still updates its own streams

    def attach(self, bus: "Bus") -> None:
        self.buses.add(bus)
        self.local.attach(bus)

    def listen(self) -> None:
        """Start reading the tenants' channels, once, when the first stream opens here."""
        with self.lock:
            if self.listener is None:
                self.listener = threading.Thread(target=self._read, name="console-events", daemon=True)
                self.listener.start()

    def _read(self) -> None:
        import redis

        pause = 1.0
        while True:
            try:
                db = redis.Redis.from_url(self.url, socket_connect_timeout=2, health_check_interval=30)
                pubsub = db.pubsub(ignore_subscribe_messages=True)
                pubsub.psubscribe(f"{PREFIX}:t:*")
                pause = 1.0
                while True:
                    message = pubsub.get_message(timeout=5.0)
                    if message and message.get("type") == "pmessage":
                        event = json.loads(message["data"])
                        for bus in list(self.buses):
                            bus.deliver(event)
            except Exception as e:  # Valkey restarted or unreachable: try again, slower each time
                log.warning("console events: Valkey subscription lost (%s), retrying", type(e).__name__)
                time.sleep(pause)
                pause = min(pause * 2, 30.0)

    def publish(self, event: dict) -> None:
        if time.monotonic() < self.down_until:
            return self.local.publish(event)
        try:
            event = {**event, "id": int(self.db.incr(f"{PREFIX}:seq"))}
            data = json.dumps(event, separators=(",", ":"))
            pipe = self.db.pipeline(transaction=False)
            pipe.rpush(f"{PREFIX}:ring", data).ltrim(f"{PREFIX}:ring", -RING, -1)
            pipe.publish(f"{PREFIX}:t:{event.get('tenant') or '-'}", data)
            pipe.execute()
        except Exception as e:
            log.warning("console events: Valkey publish failed (%s); this replica only", type(e).__name__)
            self.down_until = time.monotonic() + 30
            self.local.publish(event)

    def since(self, last: int) -> list[dict] | None:
        if time.monotonic() < self.down_until:
            return self.local.since(last)
        try:
            ring = [json.loads(x) for x in self.db.lrange(f"{PREFIX}:ring", 0, -1)]
            newest = self.db.get(f"{PREFIX}:seq")
        except Exception:
            return None
        return _after(ring, int(newest) if newest else None, last)


LOCAL = LocalBroker()
_VALKEY: dict[str, ValkeyBroker] = {}


def broker_for(url: str | None) -> LocalBroker | ValkeyBroker:
    """One broker per process and Valkey URL, so a process holds one subscription however many buses it has."""
    if not url:
        return LOCAL
    try:
        import redis  # noqa: F401
    except ImportError:
        return LOCAL
    return _VALKEY.setdefault(url, ValkeyBroker(url))


# Who may see what

@dataclass
class Scope:
    """What one stream may carry: its caller's organizations, their ancestors (for plans) and the person's own keys."""

    platform: bool = False
    orgs: frozenset[str] = frozenset()
    above: frozenset[str] = frozenset()
    people: frozenset[str] = frozenset()

    def allows(self, event: dict) -> bool:
        if event.get("user"):
            return event["user"] in self.people
        org = event.get("org")
        if org is None:
            return self.platform
        if self.platform or org in self.orgs:
            return True
        return event["topic"] in ("plan", "orgs") and org in self.above

    def shown(self, event: dict) -> str | None:
        """The organization the browser is told: never a hidden root, never one it only sees as a parent."""
        org = event.get("org")
        return org if org and not event.get("mask") and (self.platform or org in self.orgs) else None


def scope_of(ctx, p) -> Scope:
    """Read from the caller's token, its tenant and memberships; a hidden root is in reach but never named."""
    from contextgw.extensions import console_members as members
    from contextgw.providers.users import table

    uid = members.uid_of(ctx, p)
    people = {uid} if uid else set()
    if uid and (email := members.verified_email(table(ctx.cfg, "users").get(uid))):
        people.add(email)
    if is_admin(p) and p.org in (None, ROOT):
        return Scope(platform=True, people=frozenset(people))
    tenancy = ctx.tenancy
    orgs = set(tenancy.reach(p, is_admin(p)) or ())
    if is_admin(p):
        orgs |= set(members.managed_reach(ctx, p) or ())
    if uid:
        orgs |= {m["org_id"] for m in members.memberships(ctx, uid)}
        if home := tenancy.home_of(uid):
            orgs |= {home, *tenancy.descendants(home)}
    above = {a for o in orgs for a in (lineage(ctx.cfg.orgs, o) or ())} - orgs
    return Scope(orgs=frozenset(orgs), above=frozenset(above), people=frozenset(people))


# The bus: one per gateway

@dataclass(eq=False)
class Stream:
    loop: asyncio.AbstractEventLoop
    queue: asyncio.Queue
    scope: Scope
    key: str
    overflow: bool = False

    def push(self, event) -> None:
        if event is not CLOSE and not self.scope.allows(event):
            return
        try:
            self.queue.put_nowait(event)
        except asyncio.QueueFull:
            self.overflow = True


@dataclass(eq=False)
class Bus:
    ctx: object
    broker: LocalBroker | ValkeyBroker
    streams: set = field(default_factory=set)
    lock: threading.Lock = field(default_factory=threading.Lock)
    held: dict = field(default_factory=dict)  # (topic, org, user) -> when last sent, and whether one waits
    closed: bool = False

    def __post_init__(self):
        self.broker.attach(self)
        BUSES.add(self)

    def publish(self, topic: str, org: str | None = None, user: str | None = None) -> None:
        """Tell every stream that may see it that `topic` changed in `org` (or for one person); never raises."""
        try:
            if reads := getattr(self.ctx, "reads", None):
                reads.bump(topic)  # at once, before the window below: the writer's next read must see its write
            wait = WINDOW.get(topic, 0.0)
            if wait:
                key, now = (topic, org, user), time.monotonic()
                with self.lock:
                    sent, pending = self.held.get(key, (0.0, False))
                    if now - sent < wait:
                        if not pending:  # one more goes out when the window ends, so the last change is never lost
                            self.held[key] = (sent, True)
                            timer = threading.Timer(wait - (now - sent), self._trailing, (key,))
                            timer.daemon = True
                            timer.start()
                        return
                    self.held[key] = (now, False)
            self._send(topic, org, user)
        except Exception:
            log.exception("console events: publish failed")

    def _trailing(self, key: tuple) -> None:
        with self.lock:
            self.held[key] = (time.monotonic(), False)
        self._send(*key)

    def _send(self, topic: str, org: str | None, user: str | None) -> None:
        tenancy = getattr(self.ctx, "tenancy", None)
        tenant = tenancy.tenant_of(org) if tenancy and org else None
        mask = bool(tenancy and org and tenancy.hidden(org))
        self.broker.publish({"topic": topic, "org": org, "user": user, "tenant": tenant, "mask": mask,
                             "ts": int(time.time() * 1000)})

    def deliver(self, event) -> None:
        for stream in list(self.streams):
            try:
                stream.loop.call_soon_threadsafe(stream.push, event)
            except RuntimeError:  # its event loop has ended
                self.streams.discard(stream)

    def open(self, key: str, scope: Scope) -> Stream:
        """A new stream, refused past three for one person or the process cap."""
        with self.lock:
            if self.closed:
                raise ContextgwError("unavailable", "the gateway is stopping")
            mine = sum(s.key == key for s in self.streams)
            if mine >= PER_USER or sum(len(b.streams) for b in BUSES) >= PER_PROCESS:
                raise ContextgwError("rate_limited", f"at most {PER_USER} live views per person are open at once",
                                     headers={"Retry-After": "30"})
            stream = Stream(asyncio.get_running_loop(), asyncio.Queue(QUEUE), scope, key)
            self.streams.add(stream)
        if isinstance(self.broker, ValkeyBroker):
            self.broker.listen()
        return stream

    def leave(self, stream: Stream) -> None:
        with self.lock:
            self.streams.discard(stream)

    def close(self) -> None:
        """End every stream now, so the server stops without waiting on them."""
        self.closed = True
        self.deliver(CLOSE)


def close_all() -> None:
    for bus in list(BUSES):
        bus.close()


def _hook_shutdown() -> None:
    """uvicorn waits for open responses before it stops; streams end as soon as it is asked to stop."""
    try:
        from uvicorn.server import Server
    except ImportError:
        return
    if getattr(Server.handle_exit, "_console_events", False):
        return
    original = Server.handle_exit

    @functools.wraps(original)
    def handle_exit(self, *args, **kwargs):
        close_all()
        return original(self, *args, **kwargs)

    handle_exit._console_events = True
    Server.handle_exit = handle_exit


async def stream(bus: Bus, live: Stream, request: Request, last: str | None, rescope=None,
                 heartbeat: float = HEARTBEAT):
    """The event stream: a retry hint, what was missed since `last`, then changes and a heartbeat comment."""
    try:
        yield f"retry: {RETRY_MS}\n: connected\n\n"
        sent, replayed = last, set()
        if last:
            missed = await asyncio.to_thread(bus.broker.since, int(last)) if last.isdigit() else None
            if missed is None:
                yield reset(last)
            for event in missed or ():
                replayed.add(event["id"])
                sent = event["id"]
                if live.scope.allows(event):
                    yield frame(event, live.scope.shown(event))
        scoped = time.monotonic()
        while not bus.closed:
            try:
                event = await asyncio.wait_for(live.queue.get(), heartbeat)
            except TimeoutError:
                if await request.is_disconnected():
                    return
                yield ": heartbeat\n\n"
                event = None
            if event is CLOSE:
                return
            if live.overflow:
                live.overflow = False
                yield reset(sent)
            elif event is not None and event["id"] not in replayed:
                sent = event["id"]
                yield frame(event, live.scope.shown(event))
            if rescope and time.monotonic() - scoped > RESCOPE:
                scoped, live.scope = time.monotonic(), await asyncio.to_thread(rescope)
    finally:
        bus.leave(live)


# Where changes come from: the gateway's own write paths, wrapped here so call sites stay as they are

WRITES = frozenset({"create", "delete", "save", "set", "remove", "revoke", "renew", "update", "upload", "new",
                    "reset", "sync", "install", "uninstall", "invite", "leave", "grant", "pin", "forget", "restart",
                    "accept", "decline", "disconnect", "end", "action", "default", "put", "push", "ingest", "limit",
                    "join", "job", "snapshot", "rename", "move", "add", "publish", "import", "rollback", "restore",
                    "resume", "suppress", "rescan", "state"})
ALSO_WRITES = ("console_connect_source", "console_agent_access", "console_agent_space", "console_space_person",
              "console_skills_access")
RULES = (  # an operation's words, and the topics a change through it touches
    ({"group", "groups"}, ("groups",)),
    ({"invite", "accept", "decline"}, ("invites", "members")),
    ({"member", "members", "leave", "people", "person"}, ("members", "orgs")),
    ({"org", "orgs", "default"}, ("orgs",)),
    ({"token", "tokens", "session"}, ("tokens", "agents")),
    ({"agent", "agents", "memory", "memories", "forget", "pin", "discovery", "limit"}, ("agents",)),
    ({"space", "spaces", "source", "upload", "file", "folder", "document", "sync", "snapshot"},
     ("spaces", "documents")),
    ({"skill", "skills"}, ("skills",)),
    ({"install", "uninstall", "job", "module", "modules"}, ("jobs", "modules")),
    ({"guardrails", "guardrail", "template", "security"}, ("guardrails",)),
    ({"models", "runtime", "restart"}, ("settings",)),
    ({"user", "users"}, ("users",)),
)
AGENT_OPS = ("console_", "my_", "admin_", "sso_", "control.", "retention.")  # anything else is an agent's call


def topics_of(op: str) -> tuple[str, ...]:
    """The topics a successful operation changed; none for a read, so a page refetching never starts a loop."""
    words = set(op.replace(".", "_").split("_"))
    if op == "console_update":
        return ("jobs", "modules")
    if op in ("control.connect", "control.disconnect"):
        return ("settings", "orgs", "plan")
    if not op.startswith("control.") and not (op.startswith(("console_", "my_")) and (words & WRITES
                                                                                     or op in ALSO_WRITES)):
        return ()
    found = [t for names, topics in RULES if words & names for t in topics]
    return tuple(dict.fromkeys(found)) or ("settings",)


def _org(ctx, p, items: list, extra: dict | None) -> str | None:
    if extra and isinstance(extra.get("org"), str):
        return extra["org"]
    for item in items:
        if isinstance(item.get("org_id"), str):
            return item["org_id"]
        space = ctx.cfg.spaces.get(item.get("space_id")) if isinstance(item.get("space_id"), str) else None
        if space is not None:
            return space.org
    return ctx.tenancy.org_of(p)


def _people(items: list) -> set[str]:
    """The people a change is about, so their own views (an invitation, a membership) update too."""
    found = set()
    for item in items:
        if isinstance(item.get("email"), str):
            found.add(item["email"].lower())
        if isinstance(item.get("uid"), str):
            found.add(item["uid"])
    return found


def watch(ctx, bus: Bus) -> None:
    """Publish from the audit trail, organization writes, module jobs, membership changes and ingest."""
    audit = ctx._audit

    @functools.wraps(audit)
    def audited(rid, p, op, items, error=None, decisions=None, extra=None):
        audit(rid, p, op, items, error=error, decisions=decisions, extra=extra)
        try:
            if not op.startswith(AGENT_OPS):  # an agent's call, refused or not, shows in usage and the overview
                bus.publish("usage", ctx.tenancy.org_of(p))
                return
            topics = () if error else topics_of(op)
            org = _org(ctx, p, items, extra) if topics else None
            for topic in topics:
                bus.publish(topic, org)
            for person in _people(items) if topics else ():
                for topic in topics:
                    bus.publish(topic, None, person)
        except Exception:
            log.exception("console events: could not publish %s", op)

    ctx._audit = audited
    tenancy, put, remove = ctx.tenancy, ctx.tenancy.put, ctx.tenancy.remove

    def put_org(org):
        before = tenancy.cfg.orgs.get(org.org_id)
        out = put(org)
        bus.publish("orgs", org.org_id)
        if before is None or (before.plan, before.billing) != (org.plan, org.billing):
            bus.publish("plan", org.org_id)
        return out

    def remove_org(org_id, *args, **kwargs):
        parent = getattr(tenancy.cfg.orgs.get(org_id), "parent", None)
        out = remove(org_id, *args, **kwargs)
        bus.publish("orgs", parent or org_id)
        return out

    tenancy.put, tenancy.remove = put_org, remove_org
    pipeline = ctx.pipeline
    index = pipeline.index

    def indexed(doc, space_id, *args, **kwargs):
        out = index(doc, space_id, *args, **kwargs)
        space = ctx.cfg.spaces.get(space_id)
        bus.publish("documents", space.org if space else None)
        return out

    pipeline.index = indexed
    pipeline.status = Observed(pipeline.status, lambda sid: bus.publish(
        "sync", ctx.cfg.spaces[sid].org if sid in ctx.cfg.spaces else None))
    _wrap_members()
    _wrap_jobs()


class Observed(dict):
    """A space's sync status: setting it tells the console the space moved on."""

    def __init__(self, data: dict, changed):
        super().__init__(data)
        self.changed = changed

    def __setitem__(self, key, value):
        super().__setitem__(key, value)
        try:
            self.changed(key)
        except Exception:
            log.exception("console events: sync status not published")


def _bus_of(ctx) -> Bus | None:
    return getattr(ctx, "_console_events", None)


def _wrap_members() -> None:
    """Joining, leaving, accepting and declining run outside the audited operations; wrapped once per process."""
    from contextgw.extensions import console_members as members

    if getattr(members, "_console_events", False):
        return
    members._console_events = True

    def wrap(name: str, org_at: int, person) -> None:
        original = getattr(members, name)

        @functools.wraps(original)
        def run(ctx, *args, **kwargs):
            out = original(ctx, *args, **kwargs)
            if bus := _bus_of(ctx):
                org = args[org_at] if len(args) > org_at else None
                for topic in ("members", "invites", "orgs"):
                    bus.publish(topic, org)
                    for who in person(args):
                        bus.publish(topic, None, who)
            return out

        setattr(members, name, run)

    email = lambda record: {e} if (e := members.verified_email(record)) else set()  # noqa: E731
    wrap("accept", 2, lambda a: {a[0], *email(a[1])})
    wrap("decline", 1, lambda a: email(a[0]))
    wrap("join", 1, lambda a: {a[0]})
    wrap("remove_member", 0, lambda a: {a[1]} if len(a) > 1 else set())


def _wrap_jobs() -> None:
    """Each saved state of a module job, queued to running to done, reaches the operator's views."""
    from contextgw.tenancy.jobs import ModuleJobs

    if getattr(ModuleJobs._save, "_console_events", False):
        return
    original = ModuleJobs._save

    @functools.wraps(original)
    def save(self, job):
        out = original(self, job)
        for bus in list(BUSES):
            if getattr(getattr(bus.ctx, "tenancy", None), "keys", None) is self.keys:
                bus.publish("jobs")
        return out

    save._console_events = True
    ModuleJobs._save = save


def publish(ctx, topic: str, org: str | None = None, user: str | None = None) -> None:
    """The one helper a write path calls: `publish(ctx, "groups", org)`."""
    if bus := _bus_of(ctx):
        bus.publish(topic, org, user)


def mount(app: FastAPI, ctx, P) -> Bus:
    """GET /cx/v1/admin/console/events for every signed-in person, and the publishers behind it."""
    bus = Bus(ctx, broker_for(ctx.cfg.cache_store or ctx.cfg.rate_store))
    ctx._console_events = bus
    watch(ctx, bus)
    if reads := getattr(ctx, "reads", None):
        reads.enabled = ctx.cfg.cache_enabled  # every write now passes through the bus, which invalidates them
    _hook_shutdown()
    LastId = Annotated[str | None, Header(alias="Last-Event-ID", max_length=24)]

    @app.get(PATH, include_in_schema=False)
    async def events(p: P, request: Request, last: LastId = None):
        ctx.require(p, "me:view")
        scope = await asyncio.to_thread(scope_of, ctx, p)
        live = bus.open(p.token or p.agent, scope)
        body = stream(bus, live, request, last, functools.partial(scope_of, ctx, p))
        weakref.finalize(body, bus.leave, live)  # a stream that never started still gives its place back
        return StreamingResponse(body, media_type="text/event-stream", headers=HEADERS)

    return bus
