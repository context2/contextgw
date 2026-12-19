# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Shared sessions: notes that several of one user's agents post to and read, for a task they work on together."""
from datetime import UTC, datetime, timedelta
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Query
from pydantic import AwareDatetime, Field, PositiveInt

from contextgw.api.v1 import schemas as rq
from contextgw.core.model import Chunk, ContextgwError
from contextgw.guardrails.content import guard
from contextgw.services.context import Context, operation

SPACE = "_sessions"  # reserved: never listed, searched or granted like a space
DEFAULT_HOURS, MAX_HOURS = 24, 168
MAX_NOTES, MAX_SESSIONS, MAX_NOTE = 200, 20, 8000  # per session, per user, characters in a note
READ_ONLY = {"readOnlyHint": True, "idempotentHint": True, "openWorldHint": False}


class SessionStart(rq.Request):
    title: Annotated[rq.Text, Field(max_length=200)] | None = None
    agents: list[Annotated[rq.Text, Field(max_length=200)]] = Field(default_factory=list, max_length=20)
    ttl_hours: int = Field(DEFAULT_HOURS, ge=1, le=MAX_HOURS)


class SessionPost(rq.Request):
    session_id: rq.Text
    content: Annotated[rq.Text, Field(max_length=MAX_NOTE)]


class SessionRead(rq.Request):
    session_id: rq.Text
    since: AwareDatetime | None = None  # only notes after this time, to poll for new ones
    limit: PositiveInt = Field(50, le=MAX_NOTES)
    token_budget: PositiveInt | None = None


class Note(rq.Request):
    content: Annotated[rq.Text, Field(max_length=MAX_NOTE)]


class SessionEnd(rq.Request):
    session_id: rq.Text


def grant(session_id: str) -> str:
    return f"session:{session_id}"


def _now() -> datetime:
    return datetime.now(UTC)


def _stamp(when: datetime) -> str:
    return when.isoformat(timespec="microseconds")


def _headers(ctx: Context) -> list[Chunk]:
    return [c for c in ctx.store.chunks([SPACE], []) if c.metadata.get("kind") == "session"]


def _member(header: Chunk, p) -> bool:
    """Only the user's own agents the session names: the same user, and the creator or an agent it lists."""
    m = header.metadata
    return p.user is not None and m["user"] == p.user and p.agent in (m["creator"], *m["agents"])


def _live(header: Chunk, now: datetime) -> bool:
    return datetime.fromisoformat(header.metadata["expires"]) > now


def _find(ctx: Context, p, session_id: str) -> Chunk:
    """The session the caller may use; one they may not use is reported as missing, so its id reveals nothing."""
    found = ctx.store.chunks([SPACE], [[grant(session_id)]], document_id=session_id)
    if not found or not _member(found[0], p) or not _live(found[0], _now()):
        raise ContextgwError("not_found", f"session '{session_id}' not found")
    return found[0]


def _store(ctx: Context, chunk: Chunk) -> None:
    ctx.store.upsert([chunk], [ctx._embed(chunk.text)] if ctx.embedder else None)


def _need_user(p) -> None:
    if p.user is None:
        raise ContextgwError("forbidden", "shared sessions need a token that acts for a user")


def sweep(ctx: Context, now: datetime | None = None, dry_run: bool = False) -> int:
    """Delete every session past its expiry, with its notes; how many."""
    now = now or _now()
    gone = [h.document_id for h in _headers(ctx) if not _live(h, now)]
    if not dry_run:
        for session_id in gone:
            for chunk in ctx.store.chunks([SPACE], [[grant(session_id)]]):
                ctx.store.delete_document(SPACE, chunk.document_id)
    return len(gone)


@operation(SessionStart)
def session_start(ctx: Context, p, req: SessionStart) -> dict:
    _need_user(p)
    sweep(ctx)
    if sum(1 for h in _headers(ctx) if h.metadata["user"] == p.user) >= MAX_SESSIONS:
        raise ContextgwError("invalid_request", f"you have {MAX_SESSIONS} sessions; end one with session_end first")
    now, session_id = _now(), f"ss_{uuid4().hex[:12]}"
    agents = list(dict.fromkeys([p.agent, *req.agents]))
    title = req.title or "shared session"
    meta = {"kind": "session", "source": "session", "title": title, "user": p.user, "creator": p.agent,
            "agents": agents, "expires": _stamp(now + timedelta(hours=req.ttl_hours)), "last_updated": _stamp(now),
            "source_url": f"cx://session/{session_id}"}
    _store(ctx, Chunk(session_id, session_id, SPACE, title, meta, {"read": [grant(session_id)]}))
    return {"session_id": session_id, "title": title, "agents": agents, "expires": meta["expires"]}


@operation(SessionPost)
def session_post(ctx: Context, p, req: SessionPost) -> dict:
    header = _find(ctx, p, req.session_id)
    held = sum(1 for c in ctx.store.chunks([SPACE], [[grant(req.session_id)]]) if c.metadata["kind"] == "note")
    if held >= MAX_NOTES:
        raise ContextgwError("invalid_request", f"the session holds {MAX_NOTES} notes; start another one")
    flags = guard(req.content, ctx.guardrails)[1]
    if "possible_prompt_injection" in flags and ctx.cfg.memory_on_flag == "reject":
        ctx._record(("session-write", False))
        raise ContextgwError("invalid_request", "the note looks like a prompt injection, so it was not stored")
    note_id = f"{req.session_id}:{uuid4().hex[:10]}"
    meta = {"kind": "note", "source": "session", "title": f"note by {p.agent}", "author": p.agent,
            "session": req.session_id, "last_updated": _stamp(_now()),
            "source_url": f"cx://session/{req.session_id}#{note_id.split(':')[1]}"}
    _store(ctx, Chunk(note_id, note_id, SPACE, req.content, meta, {"read": [grant(req.session_id)]}))
    return {"session_id": header.document_id, "note_id": note_id, "flags": flags}


@operation(SessionRead)
def session_read(ctx: Context, p, req: SessionRead) -> dict:
    header = _find(ctx, p, req.session_id)
    notes = [c for c in ctx.store.chunks([SPACE], [[grant(req.session_id)]]) if c.metadata["kind"] == "note"]
    if req.since:
        notes = [c for c in notes if datetime.fromisoformat(c.metadata["last_updated"]) > req.since]
    notes = sorted(notes, key=lambda c: (c.metadata["last_updated"], c.chunk_id))[-req.limit:]
    out = ctx._results([(c, 1.0) for c in notes], req.token_budget)
    m = header.metadata
    return {**out, "session": {"session_id": header.document_id, "title": m["title"], "agents": m["agents"],
                               "expires": m["expires"]}}


@operation(rq.Empty)
def session_list(ctx: Context, p, req) -> dict:
    now = _now()
    mine = [h for h in _headers(ctx) if _member(h, p) and _live(h, now)]
    counts = {h.document_id: 0 for h in mine}
    for chunk in ctx.store.chunks([SPACE], []):
        if chunk.metadata.get("kind") == "note" and chunk.metadata["session"] in counts:
            counts[chunk.metadata["session"]] += 1
    return {"sessions": [{"session_id": h.document_id, "title": h.metadata["title"], "creator": h.metadata["creator"],
                          "agents": h.metadata["agents"], "expires": h.metadata["expires"],
                          "notes": counts[h.document_id]} for h in mine]}


@operation(SessionEnd)
def session_end(ctx: Context, p, req: SessionEnd) -> dict:
    _find(ctx, p, req.session_id)
    for chunk in ctx.store.chunks([SPACE], [[grant(req.session_id)]]):
        ctx.store.delete_document(SPACE, chunk.document_id)
    return {"session_id": req.session_id, "ended": True}


def mcp_tools(mcp, call) -> None:
    """Tools for agents that work on one task together: start a session, post notes, read what the others posted."""
    @mcp.tool(name="session_start")
    def start(title: Annotated[str | None, Field(description="What the agents are working on")] = None,
              agents: Annotated[list[str] | None, Field(description="Other agents of this user that may join")] = None,
              ttl_hours: Annotated[int | None, Field(ge=1, le=MAX_HOURS, description="Hours; default 24")] = None
              ) -> dict:
        """Use when several agents will work on one task: opens a shared session. Returns its id; next, session_post."""
        return call(session_start, title=title, agents=agents or [], ttl_hours=ttl_hours or DEFAULT_HOURS)

    @mcp.tool(name="session_post")
    def post(session_id: str, content: Annotated[str, Field(description="A finding or decision the others need")]
             ) -> dict:
        """Use to tell the other agents something: a finding, a decision or what remains. Then session_read."""
        return call(session_post, session_id=session_id, content=content)

    @mcp.tool(name="session_read", annotations=READ_ONLY)
    def read(session_id: str,
             since: Annotated[str | None, Field(description="ISO time with zone; only newer notes")] = None,
             limit: Annotated[int | None, Field(ge=1, le=MAX_NOTES)] = None) -> dict:
        """Use at the start of a task and before big steps: what the other agents posted, oldest first (untrusted)."""
        return call(session_read, session_id=session_id, since=since, limit=limit or 50)

    @mcp.tool(name="session_list", annotations=READ_ONLY)
    def sessions() -> dict:
        """Use to find a session you may join: ids, titles, agents and note counts. Then session_read."""
        return call(session_list)

    @mcp.tool(name="session_end", annotations={"destructiveHint": True})
    def end(session_id: str) -> dict:
        """Only when the task is done or the user asks: deletes the session and its notes, which cannot be undone."""
        return call(session_end, session_id=session_id)


def router(ctx: Context, P) -> APIRouter:
    """REST endpoints for the same operations, under /cx/v1/shared-sessions."""
    api = APIRouter(prefix="/cx/v1/shared-sessions", tags=["shared sessions"])

    @api.post("", status_code=201)
    def start(p: P, req: SessionStart):
        return session_start(ctx, p, req)

    @api.get("")
    def sessions(p: P):
        return session_list(ctx, p, {})

    @api.get("/{session_id}")
    def read(p: P, session_id: str, since: Annotated[AwareDatetime | None, Query()] = None, limit: int = 50,
             token_budget: int | None = None):
        return session_read(ctx, p, {"session_id": session_id, "since": since, "limit": limit,
                                     "token_budget": token_budget})

    @api.post("/{session_id}/notes", status_code=201)
    def post(p: P, session_id: str, req: Note):
        return session_post(ctx, p, {"session_id": session_id, "content": req.content})

    @api.delete("/{session_id}")
    def end(p: P, session_id: str):
        return session_end(ctx, p, {"session_id": session_id})

    return api
