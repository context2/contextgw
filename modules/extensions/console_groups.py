# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Groups an organization makes: people, agents and other groups, named in space access as `group:<name>`."""
import threading
import time
from typing import Annotated

from fastapi import APIRouter
from pydantic import Field, StringConstraints

from contextgw.api.v1 import schemas as rq
from contextgw.core.model import ContextgwError
from contextgw.extensions import console_members as members
from contextgw.guardrails import identity
from contextgw.providers.users import table
from contextgw.services.context import Context, operation

TABLE = "org_groups"  # entries keyed `org|name`
NAME = r"^[A-Za-z0-9_-]{2,40}$"
MAX_DEPTH = 5  # groups inside groups, counting the outermost
MAX_MEMBERS = 200  # direct members of one group, of every kind
MAX_GROUPS = 50  # groups in one organization
FRESH = 2.0  # seconds access checks reuse one read of every group; a change here clears it at once
_cache: dict[tuple, tuple[float, dict]] = {}
_lock = threading.Lock()

GroupName = Annotated[str, StringConstraints(pattern=NAME)]
Member = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9._@:-]{1,128}$")]


class GroupRef(rq.Request):
    name: GroupName


class GroupSave(GroupRef):
    description: str = Field("", max_length=200)
    users: list[Member] = Field(default_factory=list, max_length=MAX_MEMBERS)
    agents: list[Member] = Field(default_factory=list, max_length=MAX_MEMBERS)
    groups: list[GroupName] = Field(default_factory=list, max_length=MAX_MEMBERS)


# Reading groups, for the console and for access checks

def _where(cfg) -> tuple:
    return cfg.token_registry, cfg.dsn, cfg.jwks, cfg.audit


def _all(cfg) -> dict[str, dict]:
    """Every group of every organization, read at most once every FRESH seconds."""
    key, now = _where(cfg), time.monotonic()
    with _lock:
        found = _cache.get(key)
        if found and now - found[0] < FRESH:
            return found[1]
    entries = table(cfg, TABLE).all()
    with _lock:
        _cache[key] = (now, entries)
    return entries


def _forget() -> None:
    with _lock:
        _cache.clear()


def of_org(cfg, org: str) -> dict[str, dict]:
    """One organization's groups by name; never another's."""
    return {e["name"]: e for e in _all(cfg).values() if e.get("org") == org}


def resolve(groups: dict[str, dict], name: str) -> set[str]:
    """The grants a group stands for: its people and agents, and those of its groups, cycles and depth bounded."""
    out: set[str] = set()
    todo, seen = [(name, 1)], set()
    while todo:
        current, depth = todo.pop()
        entry = groups.get(current)
        if entry is None or current in seen or depth > MAX_DEPTH:
            continue
        seen.add(current)
        out |= {g for u in entry.get("users", []) for g in (f"user:{u}", f"agent:{u}")}  # a person's session is agent:
        out |= {f"agent:{a}" for a in entry.get("agents", [])}
        todo += [(child, depth + 1) for child in entry.get("groups", [])]
    return out


def expand(cfg, org: str, listed: list[str]) -> list[str]:
    """A space's read or write list with each of its organization's groups opened into the members it holds."""
    named = [g.removeprefix("group:") for g in listed if g.startswith("group:")]
    groups = of_org(cfg, org) if named else {}
    extra = set().union(*(resolve(groups, n) for n in named if n in groups)) if groups else set()
    return [*listed, *sorted(extra - set(listed))]


def member_of(cfg, org: str, who: str) -> list[str]:
    """The groups of an organization a person or agent is in, directly or through a group inside one."""
    groups = of_org(cfg, org)
    return sorted(n for n in groups if f"agent:{who}" in resolve(groups, n))


# What an organization may put in a group, or in a space's access

def tenant(ctx: Context, p) -> bool:
    return bool(members.tenant_caller(ctx, p))


def subject(person: dict) -> str:
    """How a person is named in access: what their sessions are issued to."""
    return person.get("subject") or person.get("email") or person.get("sub") or ""


def people_of(ctx: Context, p, org: str) -> dict[str, dict]:
    """People by subject: an organization's members for a customer, else everyone active here."""
    everyone = table(ctx.cfg, "users").all()
    if tenant(ctx, p):
        records = [everyone.get(m["uid"]) or {} for m in members.org_members(ctx, org)]
    else:
        records = [u for u in everyone.values() if u.get("status", "active") == "active"]
    return {s: {"subject": s, "email": r.get("email"), "name": r.get("name")} for r in records if (s := subject(r))}


def agents_of(ctx: Context, org: str, people: set[str] = frozenset()) -> set[str]:
    """Agents registered in an organization: its agent tokens issued here, never a person's or the control plane's."""
    reg = identity.registry(ctx.cfg)
    entries = list(identity.tokens(reg).values()) if reg is not None else []
    found = {e["subject"] for e in entries if e.get("kind") not in identity.PERSON_KINDS and not e.get("revoked_at")
             and (e.get("org") or ctx.cfg.default_org) == org and not e["subject"].startswith("control:")}
    return found - set(people) - identity.people(ctx.cfg)


def choices(ctx: Context, p, org: str) -> dict:
    people = people_of(ctx, p, org)
    return {"tenant": tenant(ctx, p), "groups": sorted(of_org(ctx.cfg, org)),
            "users": sorted(people.values(), key=lambda x: (x["email"] or x["subject"]).lower()),
            "agents": sorted(agents_of(ctx, org, set(people))),
            "people": sorted(set(people) | (set() if tenant(ctx, p) else identity.people(ctx.cfg)))}


def allowed_grants(ctx: Context, p, org: str) -> set[str]:
    """What a customer may name in a space's access: its groups, its people and its registered agents."""
    found = choices(ctx, p, org)
    return ({f"group:{g}" for g in found["groups"]} | {f"agent:{a}" for a in found["agents"]}
            | {g for u in found["users"] for g in (f"user:{u['subject']}", f"agent:{u['subject']}")})


def check_grants(ctx: Context, p, org: str, given: list[str], before: list[str] = ()) -> None:
    """For a customer, refuse a new grant that is not one of its own groups, people or agents."""
    if not tenant(ctx, p):
        return
    new = set(given) - set(before) - {"*"}  # everyone stays allowed: the organization's boundary still holds
    own = {f"agent:{p.agent}", f"user:{p.agent}", *([f"user:{p.user}"] if p.user else [])}  # the caller itself
    bad = sorted(new - allowed_grants(ctx, p, org) - own)
    if bad:
        raise ContextgwError("invalid_request", f"not a group, person or agent of this organization: {', '.join(bad)}"
                             '; use "*" for everyone, or one of its groups, people or registered agents')


def check_token_groups(ctx: Context, p, names: list[str]) -> None:
    """For a customer, a token's groups are only groups its organization made."""
    if tenant(ctx, p) and (bad := sorted(set(names) - set(of_org(ctx.cfg, ctx.tenancy.org_of(p))))):
        raise ContextgwError("invalid_request", f"no such group in this organization: {', '.join(bad)}")


def _depth(groups: dict[str, dict], name: str, path: tuple[str, ...] = ()) -> int:
    """How deep a group nests; a cycle back to one on the path is refused in plain words."""
    if name in path:
        raise ContextgwError("invalid_request", "a group cannot contain itself, directly or through its groups")
    kids = [g for g in groups.get(name, {}).get("groups", []) if g in groups]
    return 1 + max((_depth(groups, k, (*path, name)) for k in kids), default=0)


def _validate(ctx: Context, p, org: str, req: GroupSave, groups: dict[str, dict]) -> dict:
    users, agents, subs = (list(dict.fromkeys(x)) for x in (req.users, req.agents, req.groups))
    if len(users) + len(agents) + len(subs) > MAX_MEMBERS:
        raise ContextgwError("invalid_request", f"a group holds at most {MAX_MEMBERS} members")
    people = people_of(ctx, p, org)
    if bad := sorted(set(users) - set(people)):
        raise ContextgwError("invalid_request", f"not a person of this organization: {', '.join(bad)}")
    if bad := sorted(set(agents) - agents_of(ctx, org, set(people))):
        raise ContextgwError("invalid_request", f"not an agent of this organization: {', '.join(bad)}")
    if bad := sorted(set(subs) - set(groups)):
        raise ContextgwError("invalid_request", f"no such group in this organization: {', '.join(bad)}")
    entry = {**groups.get(req.name, {}), "org": org, "name": req.name, "description": req.description.strip(),
             "users": users, "agents": agents, "groups": subs, "updated_at": int(time.time()),
             "updated_by": p.user or p.agent}
    proposed = {**groups, req.name: entry}
    for name in proposed:
        if _depth(proposed, name) > MAX_DEPTH:
            raise ContextgwError("invalid_request", f"groups nest at most {MAX_DEPTH} deep")
    return entry


def _shown(ctx: Context, org: str, entry: dict, groups: dict[str, dict]) -> dict:
    used = sorted(s.space_id for s in ctx.cfg.spaces.values() if (s.org or ctx.cfg.default_org) == org
                  and f"group:{entry['name']}" in (*s.read, *s.write))
    reached = resolve(groups, entry["name"])
    return {k: entry.get(k) for k in ("name", "description", "users", "agents", "groups", "created_at",
                                      "updated_at")} | {
        "members": len(entry.get("users", [])) + len(entry.get("agents", [])) + len(entry.get("groups", [])),
        "reach": len({g.split(":", 1)[1] for g in reached}), "spaces": used,
        "parents": sorted(n for n, e in groups.items() if entry["name"] in e.get("groups", []))}


# Operations: a list for anyone who sees access, changes for an admin, inside the caller's own organization

@operation(rq.Empty)
def console_groups(ctx: Context, p, req) -> dict:
    """The groups of the caller's organization, with how many members each holds."""
    ctx.require(p, "access:view")
    org = ctx.tenancy.org_of(p)
    groups = of_org(ctx.cfg, org)
    return {"groups": [_shown(ctx, org, groups[n], groups) for n in sorted(groups)], "limit": MAX_GROUPS}


@operation(rq.Empty)
def console_group_choices(ctx: Context, p, req) -> dict:
    """What access and groups may name: this organization's groups, people and registered agents."""
    ctx.require(p, "access:view")
    return choices(ctx, p, ctx.tenancy.org_of(p))


def _one(ctx: Context, org: str, name: str) -> dict[str, dict]:
    groups = of_org(ctx.cfg, org)
    if name not in groups:
        raise ContextgwError("not_found", f"group '{name}' not found")
    return groups


@operation(GroupRef)
def console_group(ctx: Context, p, req: GroupRef) -> dict:
    ctx.require(p, "access:view")
    org = ctx.tenancy.org_of(p)
    groups = _one(ctx, org, req.name)
    return _shown(ctx, org, groups[req.name], groups)


@operation(GroupSave)
def console_create_group(ctx: Context, p, req: GroupSave) -> dict:
    ctx.require_admin(p)
    org = ctx.tenancy.org_of(p)
    groups = of_org(ctx.cfg, org)
    if req.name == "choices":
        raise ContextgwError("invalid_request", "that name is taken; pick another")
    if req.name in groups:
        raise ContextgwError("conflict", f"a group named '{req.name}' already exists")
    if len(groups) >= MAX_GROUPS:
        raise ContextgwError("invalid_request", f"an organization holds at most {MAX_GROUPS} groups")
    entry = _validate(ctx, p, org, req, groups) | {"created_at": int(time.time()), "created_by": p.user or p.agent}
    table(ctx.cfg, TABLE).put(f"{org}|{req.name}", entry)
    _forget()
    return {"name": req.name, "created": True}


@operation(GroupSave)
def console_update_group(ctx: Context, p, req: GroupSave) -> dict:
    ctx.require_admin(p)
    org = ctx.tenancy.org_of(p)
    groups = _one(ctx, org, req.name)
    table(ctx.cfg, TABLE).put(f"{org}|{req.name}", _validate(ctx, p, org, req, groups))
    _forget()
    return {"name": req.name, "updated": True}


@operation(GroupRef)
def console_delete_group(ctx: Context, p, req: GroupRef) -> dict:
    """Delete a group: it leaves the spaces and groups that name it, unless a space would keep no reader."""
    from contextgw.extensions import console_spaces as spaces  # imported late: spaces checks grants here

    ctx.require_admin(p)
    org = ctx.tenancy.org_of(p)
    groups = _one(ctx, org, req.name)
    grant = f"group:{req.name}"
    named = [s for s in ctx.cfg.spaces.values() if (s.org or ctx.cfg.default_org) == org
             and grant in (*s.read, *s.write)]
    if blocked := sorted(s.name for s in named if set(s.read) == {grant}):
        raise ContextgwError("invalid_request", f"{', '.join(blocked)} would have no reader left; add one first")
    for space in named:
        config = spaces._current(ctx, space.space_id)
        config |= {"read": [g for g in config["read"] if g != grant],
                   "write": [g for g in config.get("write", []) if g != grant]}
        spaces._update(ctx, spaces.SpaceConfig.model_validate(config))
    tbl = table(ctx.cfg, TABLE)
    for name, entry in groups.items():
        if req.name in entry.get("groups", []):
            tbl.put(f"{org}|{name}", {**entry, "groups": [g for g in entry["groups"] if g != req.name]})
    tbl.take(f"{org}|{req.name}")
    _forget()
    return {"name": req.name, "deleted": True, "spaces": sorted(s.space_id for s in named)}


def mount(app, ctx: Context, P) -> None:
    """Routes under /cx/v1/admin/console/groups."""
    api = APIRouter(prefix="/cx/v1/admin/console/groups")

    @api.get("")
    def list_groups(p: P):
        return console_groups(ctx, p, {})

    @api.get("/choices")
    def group_choices(p: P):
        return console_group_choices(ctx, p, {})

    @api.post("", status_code=201)
    def create_group(p: P, req: GroupSave):
        return console_create_group(ctx, p, req)

    @api.get("/{name}")
    def get_group(p: P, name: str):
        return console_group(ctx, p, {"name": name})

    @api.put("/{name}")
    def update_group(p: P, name: str, req: GroupSave):
        return console_update_group(ctx, p, req.model_copy(update={"name": name}))

    @api.delete("/{name}")
    def delete_group(p: P, name: str):
        return console_delete_group(ctx, p, {"name": name})

    app.include_router(api)
