# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The skills registry: versioned skill folders an organization publishes and its agents load over MCP."""
import base64
import hashlib
import io
import json
import threading
import time
import zipfile
from contextlib import suppress
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Header, Query
from fastapi.responses import Response
from pydantic import AfterValidator, Field, StringConstraints

from contextgw.api.v1 import schemas as rq
from contextgw.core.model import ISO, Chunk, ContextgwError, Principal, request_id
from contextgw.extensions import console_groups as groups
from contextgw.extensions import console_spaces as spaces
from contextgw.extensions import skills_formats as fmt
from contextgw.extensions.skills_formats import NAME, SkillFile
from contextgw.extensions.skills_store import SkillStore, of
from contextgw.guardrails import audit
from contextgw.guardrails.identity import has, is_admin
from contextgw.services.context import Context, operation

try:  # the scan and its policy, and the Ultimate insights: each optional until its module is installed
    from contextgw.extensions import skill_policy
except ImportError:
    skill_policy = None
try:
    from contextgw.extensions import skills_intelligence as insights
except ImportError:
    insights = None

READ_ONLY = {"readOnlyHint": True, "idempotentHint": True, "openWorldHint": False}
LOADS = ("skills_get",)  # what usage counts: a skill loaded
BLOCKED = "This version is blocked by a security check."
MAX_IMPORT = 50
CATALOG_SKILLS = 50  # the most skills a connecting agent is told about by name
CATALOG_CHARS = 4000  # and the most characters those lines take
RESERVED = {"usage", "import", "quality", "recommend"}  # console paths that sit beside a skill's own
_locks: dict[str, threading.Lock] = {}
_recent: dict[tuple, tuple[float, list]] = {}


def _name(value: str) -> str:
    if not NAME.match(value):
        raise ValueError("a skill name uses lower case letters, digits and single hyphens, up to 64 characters")
    return value


SkillName = Annotated[str, AfterValidator(_name)]
Path = Annotated[str, StringConstraints(min_length=1, max_length=255)]
Mine = Annotated[list[spaces.Grant], Field(max_length=100)]


class FileIn(rq.Request):
    path: Path
    data: str  # base64


class Content(rq.Request):
    files: list[FileIn] | None = None
    zip: str | None = None  # base64
    skill_md: str | None = None


class SkillIn(Content):
    name: SkillName
    read: Mine = ["*"]
    write: Mine = []


class NewVersion(Content):
    based_on: int | None = Field(None, ge=1)


class VersionIn(NewVersion):
    name: SkillName


class ImportIn(rq.Request):
    kind: Literal["github", "gitlab"]
    repo: Annotated[str, StringConstraints(pattern=r"^[\w.-]+(/[\w.-]+)+$", max_length=200)]
    ref: Annotated[str, StringConstraints(min_length=1, max_length=200)] = "main"
    path: Annotated[str, StringConstraints(max_length=255)] = ""
    names: list[SkillName] | None = None
    read: Mine = ["*"]
    token: spaces.Secret | None = None


class Ref(rq.Request):
    name: SkillName


class VersionRef(Ref):
    version: int = Field(ge=1)


class FileRef(VersionRef):
    path: Path


class AccessIn(Ref):
    read: Mine = Field(min_length=1)
    write: Mine = []


class CheckIn(Ref):
    agent: Annotated[str, StringConstraints(min_length=1, max_length=128)]
    user: Annotated[str, StringConstraints(max_length=128)] | None = None
    groups: Annotated[list[Annotated[str, StringConstraints(min_length=1, max_length=64)]], Field(max_length=50)] = []
    version: int | None = Field(None, ge=1)


class VersionBody(rq.Request):
    version: int = Field(ge=1)


class Removal(Ref):
    purge: bool = False


class Download(Ref):
    version: int | None = Field(None, ge=1)


class Listing(rq.Request):
    q: str = Field("", max_length=200)
    state: Literal["active", "deleted"] = "active"


class Days(rq.Request):
    days: int = Field(30, ge=1, le=365)


class Loading(rq.Request):
    cursor: str | None = None
    limit: int = Field(50, ge=1, le=100)
    index: bool = False  # the skill:// index: every file of every skill, with its digest


class Query_(rq.Request):
    query: rq.Query
    top_k: int = Field(5, ge=1, le=20)


class Load(Ref):
    version: int | None = Field(None, ge=1)


class LoadFile(Load):
    path: Path
    org: str | None = None  # the organization in a skill:// address; it must be the caller's own


# Who may do what: grants decide, a role only decides who may publish

def _org(ctx: Context, p: Principal) -> str:
    return ctx.tenancy.org_of(p)


def _open(ctx: Context, org: str, listed: list[str]) -> list[str]:
    return groups.expand(ctx.cfg, org, listed)


def may_write(ctx: Context, p: Principal, skill: dict | None) -> bool:
    """An admin, or someone in the skill's write list; for a new skill, anyone who may publish."""
    if skill is None:
        return has(p, "skills:publish")
    return is_admin(p) or p.can(_open(ctx, skill["org"], skill["write"]))


def may_read(ctx: Context, p: Principal, skill: dict) -> bool:
    """An admin of the organization, a reader by grant, or a writer."""
    return is_admin(p) or p.can(_open(ctx, skill["org"], skill["read"])) or may_write(ctx, p, skill)


def readable_skills(ctx: Context, p: Principal) -> list[dict]:
    """The active skills of the caller's organization that the caller may load."""
    return [s for s in of(ctx).skills(_org(ctx, p)) if s["state"] == "active" and may_read(ctx, p, s)]


def offered(ctx: Context, p: Principal) -> list[dict]:
    """The skills an agent is offered over MCP: those it may load, kept to its profile's list when it has one."""
    from contextgw.extensions import profiles
    limit = profiles.allowed_skills(ctx, p)
    return [s for s in readable_skills(ctx, p) if limit is None or s["name"] in limit]


def _find(ctx: Context, p: Principal, name: str, write: bool = False, deleted: bool = False) -> dict:
    """The skill, or not found: a skill the caller may not read is never revealed."""
    skill = of(ctx).skill(_org(ctx, p), name)
    shown = skill and (skill["state"] == "active" or (deleted and is_admin(p)))
    if not shown or not may_read(ctx, p, skill):
        raise ContextgwError("not_found", f"No skill named {name} you may load.")
    if write and not may_write(ctx, p, skill):
        raise ContextgwError("forbidden", "You cannot change this skill; ask an admin for write access.")
    return skill


def _who(p: Principal) -> str:
    if p.user:
        return f"user:{p.user}"
    return f"user:{p.agent}" if p.kind else f"agent:{p.agent}"


def _lock(org: str, name: str) -> threading.Lock:
    return _locks.setdefault(f"{org}|{name}", threading.Lock())


# Reading a version

def _files_of(store: SkillStore, org: str, row: dict) -> list[SkillFile]:
    return [SkillFile(f["path"], store.blob(org, f["sha"])) for f in row["files"]]


def _instructions(store: SkillStore, org: str, row: dict) -> str:
    entry = next((f for f in row["files"] if f["path"] == "SKILL.md"), None)
    if entry is None:
        return ""
    text = store.blob(org, entry["sha"]).decode(errors="replace")
    try:
        return fmt.parse_header(text)[1]
    except ContextgwError:
        return text


def _shown_state(row: dict, latest: int | None) -> str:
    return "superseded" if row["state"] == "served" and latest and row["version"] < latest else row["state"]


def _scan_view(scan: dict) -> dict:
    out = {k: scan.get(k) for k in ("verdict", "rules_version", "scanned_at", "counts")}
    if scan.get("review"):
        out["review"] = {k: scan["review"].get(k) for k in ("verdict", "state")}
    return out


def _version_view(ctx: Context, skill: dict, row: dict) -> dict:
    store, org, name = of(ctx), skill["org"], skill["name"]
    files = [{**{k: f[k] for k in ("path", "size", "digest", "type")}, "uri": f"skill://{org}/{name}/{f['path']}"}
             for f in row["files"]]
    return {"name": name, "version": row["version"], "digest": row["digest"], "size": row["size"],
            "header": row["header"], "instructions": _instructions(store, org, row), "files": files,
            "scan": _scan_view(row["scan"]), "state": _shown_state(row, skill.get("latest")),
            "published_at": row["published_at"], "published_by": row["published_by"], "source": row["source"],
            "_meta": {"contextgw": {"digest": row["digest"], "verdict": row["scan"].get("verdict"),
                                    "rules_version": row["scan"].get("rules_version")}}}


def _verdict(skill: dict, rows: list[dict]) -> str:
    row = next((r for r in rows if r["version"] == skill.get("latest")), None) or (rows[-1] if rows else None)
    return (row or {"scan": {}})["scan"].get("verdict") or "pass"


def _summary(skill: dict, rows: list[dict], console: bool, loads: dict | None = None) -> dict:
    out = {"name": skill["name"], "description": skill.get("description", ""), "latest": skill.get("latest"),
           "updated_at": skill.get("updated_at"), "verdict": _verdict(skill, rows)}
    if console:
        out |= {"read": skill["read"], "write": skill["write"], "versions": len(rows), "state": skill["state"],
                "quarantined": sum(r["state"] == "quarantined" for r in rows), "pinned": skill.get("pinned", False),
                "loads_7d": (loads or {}).get(skill["name"], 0)}
    return out


def _limits(ctx: Context, org: str) -> dict:
    caps = (ctx.tenancy.plan_of(org).get("limits") or {}) if ctx.tenancy.managed else {}
    held = gauges(ctx, org)
    return {"skills": {"used": held["skills"], "cap": caps.get("skills")},
            "skill_bytes": {"used": held["skill_bytes"], "cap": caps.get("skill_bytes")}}


def gauges(ctx: Context, org_id: str) -> dict:
    """What an organization holds: skills, and the bytes they take."""
    store = of(ctx)
    return {"skills": store.count_of(org_id), "skill_bytes": store.bytes_of(org_id)}


# The search projection: each served latest is one document in the reserved space `_skills:<org>`

def index(ctx: Context, org: str, skill: dict, row: dict | None) -> None:
    """Index the skill's served latest, or drop it from search when there is none."""
    space = f"_skills:{org}"
    with ctx.pipeline.lock:
        if skill["state"] != "active" or row is None:
            ctx.store.delete_document(space, skill["name"])
            return
        text = f"{skill['name']}\n{row['header']['description']}\n\n{_instructions(of(ctx), org, row)}"[:20000]
        chunk = Chunk(f"{space}:{skill['name']}", skill["name"], space, text,
                      {"name": skill["name"], "source": "skills", "last_updated": row["published_at"]},
                      {"read": list(skill["read"])})
        ctx.store.upsert([chunk], ctx.embedder.embed([text]) if ctx.embedder else None)


def _reindex(ctx: Context, org: str, name: str) -> None:
    store = of(ctx)
    skill = store.skill(org, name)
    row = store.version(org, name, skill["latest"]) if skill and skill.get("latest") else None
    if skill:
        index(ctx, org, skill, row if row and row["state"] == "served" else None)


# Publishing

STUB = {"verdict": "pass", "findings": [], "counts": {}, "rules_version": "0"}


def check(ctx: Context, org: str, name: str, files: list[SkillFile], header: dict, previous: dict | None) -> dict:
    """The scan of one version, with the organization's policy; a pass with no findings until the scan is installed."""
    if skill_policy is None:
        return {**STUB, "scanned_at": datetime.now(UTC).strftime(ISO)}
    return skill_policy.check_version(ctx, org, name, files, header, previous)


def publish(ctx: Context, p: Principal, org: str, name: str, files: list[SkillFile], source: dict,
            based_on: int | None = None, acl: dict | None = None) -> dict:
    """Scan and store a new version of a skill, creating the skill first when `acl` is given."""
    store = of(ctx)
    files = fmt.checked(files, ctx.cfg)
    try:
        header, _ = fmt.parse_header(next(f for f in files if f.path == "SKILL.md").data.decode())
    except UnicodeDecodeError:
        raise ContextgwError("invalid_request", "SKILL.md must be text.") from None
    if header["name"] != name:
        raise ContextgwError("invalid_request", "Name must match the folder name.")
    with _lock(org, name):
        skill = store.skill(org, name)
        if skill and skill["state"] == "deleted":
            raise ContextgwError("conflict", f"{name} was deleted; restore it first.")
        if skill is None and acl is None:
            raise ContextgwError("not_found", f"No skill named {name} you may load.")
        latest = store.version(org, name, skill["latest"]) if skill and skill.get("latest") else None
        if based_on is not None and skill and skill.get("latest") != based_on:
            raise ContextgwError("conflict", "Someone published a newer version; reload and try again.")
        digest = fmt.digest_of(files)
        if latest and latest["digest"] == digest:
            return {"name": name, "version": latest["version"], "unchanged": True, "state": latest["state"],
                    "verdict": latest["scan"].get("verdict"), "org_id": org}
        if skill is None:
            ctx.tenancy.within(p, "skills", lambda: store.count_of(org))
        held = store.shas(org)
        distinct = {hashlib.sha256(f.data).hexdigest(): len(f.data) for f in files}
        new = sum(size for sha, size in distinct.items() if sha not in held)
        ctx.tenancy.within_bytes(p, "skill_bytes", lambda: sum(held.values()), new)
        before = latest and {"version": latest["version"], "header": latest["header"], "digest": latest["digest"]}
        scan = check(ctx, org, name, files, header, before)
        state = "quarantined" if scan["verdict"] == "block" else "served"
        row = store.add_version(org, name, [{"path": f.path, "data": f.data, "type": fmt.mime(f.path, f.data)}
                                            for f in files], header, scan, state, source, _who(p))
        fields = {"description": header["description"]}
        if skill is None:
            fields |= {"read": acl["read"], "write": acl["write"], "created_by": _who(p), "state": "active"}
        if state == "served":
            fields |= {"latest": row["version"], "pinned": False}
        skill = store.set_skill(org, name, **fields)
    if state == "served":
        index(ctx, org, skill, row)
        if insights is not None:
            with suppress(Exception):  # a failing review never blocks a publish
                insights.after_publish(ctx, p, org, name, row["version"])
    return {"name": name, "version": row["version"], "state": state, "verdict": scan["verdict"],
            "findings_count": len(scan.get("findings") or []), "org_id": org}


def _intake(ctx: Context, req: Content) -> list[SkillFile]:
    """The files of one skill from whichever form the request used."""
    given = [x for x in (req.files, req.zip, req.skill_md) if x is not None]
    if len(given) != 1:
        raise ContextgwError("invalid_request", "Send the skill as files, a zip or SKILL.md text, one of them.")
    if req.skill_md is not None:
        return fmt.from_skill_md(req.skill_md)
    if req.zip is not None:
        try:
            found = fmt.from_zip(base64.b64decode(req.zip, validate=True), ctx.cfg)
        except ValueError:
            raise ContextgwError("invalid_request", "The zip is not valid base64.") from None
        if len(found) != 1:
            raise ContextgwError("invalid_request", "That zip holds several skills; send one skill at a time.")
        return next(iter(found.values()))
    return fmt.from_files([f.model_dump() for f in req.files], ctx.cfg)


def once(ctx: Context, org: str, key: str | None, run):
    """Run a write once per Idempotency-Key for a day; a repeat gets the first answer."""
    if not key:
        return run()
    from contextgw.tenancy.control import job_key

    jobs, slot = of(ctx).jobs, f"idem:{org}:{job_key(key)}"
    seen = jobs.get(slot)
    if seen and time.time() - seen["at"] < 86400:
        return seen["result"]
    out = run()
    jobs.put(slot, {"at": time.time(), "result": out})
    return out


@operation(SkillIn)
def console_skills_create(ctx: Context, p, req: SkillIn) -> dict:
    ctx.require(p, "skills:publish")
    org, store = _org(ctx, p), of(ctx)
    if store.skill(org, req.name) or req.name in RESERVED:
        raise ContextgwError("conflict", f"A skill named {req.name} already exists.")
    groups.check_grants(ctx, p, org, [*req.read, *req.write])
    read, write = list(req.read), list(req.write)
    if not is_admin(p):  # whoever makes a skill may use and change it
        mine = [f"agent:{p.agent}", *([f"user:{p.user}"] if p.user else [])]
        read, write = [*read, *[g for g in mine if g not in read]], [*write, *[g for g in mine if g not in write]]
    return publish(ctx, p, org, req.name, _intake(ctx, req), {"kind": "upload"}, None,
                   {"read": read, "write": write})


@operation(VersionIn)
def console_skills_publish(ctx: Context, p, req: VersionIn) -> dict:
    ctx.require(p, "skills:publish")
    skill = _find(ctx, p, req.name, write=True)
    return publish(ctx, p, skill["org"], req.name, _intake(ctx, req), {"kind": "upload"}, req.based_on)


@operation(ImportIn)
def console_skills_import(ctx: Context, p, req: ImportIn) -> dict:
    ctx.require(p, "skills:publish")
    org, store = _org(ctx, p), of(ctx)
    groups.check_grants(ctx, p, org, req.read)
    if req.token and groups.tenant(ctx, p):
        raise ContextgwError("invalid_request", "Tokens cannot be saved here yet; import from a public repository.")
    token = spaces.resolve_env({"t": req.token})["t"] if req.token else None
    try:
        found = fmt.from_git(req.kind, req.repo, req.ref, req.path, token, ctx.cfg)
    except ContextgwError:
        raise
    except Exception:
        raise ContextgwError("invalid_request", "The repository could not be read; check its address and branch.") \
            from None
    done, skipped, tried = [], list(found.skipped), 0
    mine = [f"agent:{p.agent}", *([f"user:{p.user}"] if p.user else [])]
    for key, files in found.items():
        if req.names is not None and key not in req.names:
            continue
        tried += 1
        if tried > MAX_IMPORT:
            skipped.append({"path": key, "reason": f"At most {MAX_IMPORT} skills are imported in one call."})
            continue
        source = {"kind": req.kind, "repo": req.repo, "ref": req.ref, "commit": found.commit, "path": key}
        try:
            if not NAME.match(key):
                raise ContextgwError("invalid_request", "Name must match the folder name.")
            skill = store.skill(org, key)
            if skill:
                _find(ctx, p, key, write=True)
            acl = None if skill else {"read": [*req.read, *([] if is_admin(p) else mine)],
                                      "write": [] if is_admin(p) else mine}
            out = publish(ctx, p, org, key, files, source, None, acl)
            done.append({k: out.get(k) for k in ("name", "version", "state", "verdict")})
        except ContextgwError as e:
            skipped.append({"path": key, "reason": e.message})
    return {"imported": done, "skipped": skipped, "org_id": org}


# Changing a skill

def _latest_served(rows: list[dict]) -> int | None:
    return next((r["version"] for r in reversed(rows) if r["state"] == "served"), None)


@operation(VersionRef)
def console_skills_rollback(ctx: Context, p, req: VersionRef) -> dict:
    ctx.require(p, "me:view")
    skill = _find(ctx, p, req.name, write=True)
    row = of(ctx).version(skill["org"], req.name, req.version)
    if row is None or row["state"] != "served":
        raise ContextgwError("invalid_request", f"Version {req.version} cannot be served.")
    of(ctx).set_skill(skill["org"], req.name, latest=req.version, pinned=True)
    _reindex(ctx, skill["org"], req.name)
    return {"name": req.name, "latest": req.version, "pinned": True, "org_id": skill["org"]}


@operation(Ref)
def console_skills_resume(ctx: Context, p, req: Ref) -> dict:
    ctx.require(p, "me:view")
    skill = _find(ctx, p, req.name, write=True)
    latest = _latest_served(of(ctx).versions(skill["org"], req.name))
    of(ctx).set_skill(skill["org"], req.name, latest=latest, pinned=False)
    _reindex(ctx, skill["org"], req.name)
    return {"name": req.name, "latest": latest, "pinned": False, "org_id": skill["org"]}


@operation(AccessIn)
def console_skills_access(ctx: Context, p, req: AccessIn) -> dict:
    ctx.require(p, "me:view")
    skill = _find(ctx, p, req.name, write=True)
    groups.check_grants(ctx, p, skill["org"], [*req.read, *req.write], [*skill["read"], *skill["write"]])
    skill = of(ctx).set_skill(skill["org"], req.name, read=list(req.read), write=list(req.write))
    _reindex(ctx, skill["org"], req.name)
    rows = of(ctx).versions(skill["org"], req.name)
    return {**_summary(skill, rows, True), "org_id": skill["org"]}


@operation(CheckIn)
def console_skills_check(ctx: Context, p, req: CheckIn) -> dict:
    """Whether an agent, with its groups and the person it acts for, may load a skill, and why."""
    ctx.require(p, "access:view")
    org, store = _org(ctx, p), of(ctx)
    skill = store.skill(org, req.name)
    if skill is None or skill["state"] != "active":
        raise ContextgwError("not_found", f"No skill named {req.name}.")
    who = Principal(req.agent, req.user or None, tuple(f"group:{g}" for g in req.groups), org=org)
    readers = _open(ctx, org, skill["read"])
    writers = _open(ctx, org, skill["write"])
    reads, writes = who.can(readers), who.can(writers)
    matched = sorted({g for s in who.sets() for g in s} & {*readers, *writers})
    reasons = [{"kind": "access", "ok": reads or writes,
                "text": f"{req.agent} is on the skill's access list." if reads or writes
                else f"{req.agent} is not on the skill's access list."}]
    n = req.version or skill.get("latest")
    row = store.version(org, req.name, n) if n else None
    if n is None:
        reasons.append({"kind": "version", "ok": False, "text": "No version of this skill can be loaded yet."})
    elif row is None:
        reasons.append({"kind": "version", "ok": False, "text": f"There is no version {n}."})
    elif row["state"] == "served":
        reasons.append({"kind": "version", "ok": True, "text": f"Version {n} can be loaded."})
    else:
        reasons.append({"kind": "version", "ok": False, "text": f"Version {n} is held back by Skill Security."})
    return {"allowed": all(r["ok"] for r in reasons), "reasons": reasons, "version": n, "latest": skill.get("latest"),
            "files": len(row["files"]) if row else 0, "matched": matched}


@operation(Removal)
def console_skills_delete(ctx: Context, p, req: Removal) -> dict:
    ctx.require_admin(p)
    org, store = _org(ctx, p), of(ctx)
    skill = store.skill(org, req.name)
    if skill is None:
        raise ContextgwError("not_found", f"No skill named {req.name} you may load.")
    if req.purge:
        store.purge(org, req.name)
        index(ctx, org, {**skill, "state": "deleted"}, None)
        return {"name": req.name, "deleted": True, "purged": True, "org_id": org}
    for row in store.versions(org, req.name):
        store.set_version(org, req.name, row["version"], state="withdrawn", was=row["state"])
    skill = store.set_skill(org, req.name, state="deleted", deleted_at=datetime.now(UTC).strftime(ISO))
    index(ctx, org, skill, None)
    return {"name": req.name, "deleted": True, "org_id": org}


@operation(Ref)
def console_skills_restore(ctx: Context, p, req: Ref) -> dict:
    ctx.require_admin(p)
    org, store = _org(ctx, p), of(ctx)
    skill = store.skill(org, req.name)
    if skill is None or skill["state"] != "deleted":
        raise ContextgwError("not_found", f"No deleted skill named {req.name}.")
    ctx.tenancy.within(p, "skills", lambda: store.count_of(org))
    previous = None
    for row in store.versions(org, req.name):  # each version is judged again with the policy of today
        scan = check(ctx, org, req.name, _files_of(store, org, row), row["header"], previous)
        kept = (row.get("scan") or {}).get("review")
        if kept and kept.get("state") == "done" and skill_policy is not None:
            scan = {**scan, "review": kept, "verdict": skill_policy.merged(scan.get("static_verdict", scan["verdict"]),
                                                                         {"review": kept})}
        store.set_version(org, req.name, row["version"], scan=scan,
                          state="quarantined" if scan["verdict"] == "block" else "served")
        previous = {"version": row["version"], "header": row["header"], "digest": row["digest"]}
    latest = _latest_served(store.versions(org, req.name))
    store.set_skill(org, req.name, state="active", latest=latest, pinned=False, deleted_at=None)
    _reindex(ctx, org, req.name)
    return {"name": req.name, "restored": True, "org_id": org}


# Reading, for the console

@operation(Listing)
def console_skills_list(ctx: Context, p, req: Listing) -> dict:
    ctx.require(p, "me:view")
    org, store = _org(ctx, p), of(ctx)
    rows, loads = store.org_versions(org), _recent_loads(ctx, org)
    wanted = req.q.lower()
    found = [s for s in store.skills(org) if (s["state"] == req.state) and (req.state == "active" or is_admin(p))
             and may_read(ctx, p, s) and (not wanted or wanted in f"{s['name']} {s.get('description', '')}".lower())]
    on = ctx.intelligence.engine.on
    return {"skills": [_summary(s, rows.get(s["name"], []), True, loads) for s in found], "limits": _limits(ctx, org),
            "insights": {k: on(f"skill_{f}", p) for k, f in (("review", "review"), ("recommend", "recommendation"),
                                                            ("quality", "quality"))}}


@operation(Ref)
def console_skills_get(ctx: Context, p, req: Ref) -> dict:
    ctx.require(p, "me:view")
    skill = _find(ctx, p, req.name, deleted=True)
    rows = of(ctx).versions(skill["org"], req.name)
    seen = can_see_blocked(ctx, p, skill)
    shown = [r for r in rows if seen or r["state"] == "served"]
    latest = next((r for r in rows if r["version"] == skill.get("latest")), None)
    return {"skill": _summary(skill, rows, True),
            "versions": [{"version": r["version"], "state": _shown_state(r, skill.get("latest")),
                          "verdict": r["scan"].get("verdict"), "digest": r["digest"], "size": r["size"],
                          "published_at": r["published_at"], "published_by": r["published_by"],
                          "source": r["source"]} for r in reversed(shown)],
            "latest": _version_view(ctx, skill, latest) if latest else None}


def can_see_blocked(ctx: Context, p: Principal, skill: dict) -> bool:
    return is_admin(p) or p.can(_open(ctx, skill["org"], skill["write"]))


def _row(ctx: Context, p: Principal, name: str, n: int) -> tuple[dict, dict]:
    skill = _find(ctx, p, name, deleted=True)
    row = of(ctx).version(skill["org"], name, n)
    if row is None or (row["state"] != "served" and not can_see_blocked(ctx, p, skill)):
        raise ContextgwError("not_found", f"No version {n} of {name}.")
    return skill, row


@operation(VersionRef)
def console_skills_version(ctx: Context, p, req: VersionRef) -> dict:
    ctx.require(p, "me:view")
    skill, row = _row(ctx, p, req.name, req.version)
    writer = can_see_blocked(ctx, p, skill)
    found = [{k: v for k, v in f.items() if writer or k != "excerpt"} for f in row["scan"].get("findings") or []]
    return {**_version_view(ctx, skill, row), "findings": found}


def _content(path: str, data: bytes, digest: str) -> dict:
    try:
        text, encoding = data.decode(), "utf-8"
    except UnicodeDecodeError:
        text, encoding = base64.b64encode(data).decode(), "base64"
    return {"path": path, "content": text, "encoding": encoding, "size": len(data), "digest": digest}


def _entry(row: dict, path: str, name: str) -> dict:
    entry = next((f for f in row["files"] if f["path"] == path), None)
    if entry is None:
        raise ContextgwError("not_found", f"No file {path} in {name}.")
    return entry


@operation(FileRef)
def console_skills_file(ctx: Context, p, req: FileRef) -> dict:
    ctx.require(p, "me:view")
    skill, row = _row(ctx, p, req.name, req.version)
    entry = _entry(row, req.path, req.name)
    return _content(req.path, of(ctx).blob(skill["org"], entry["sha"]), entry["digest"])


def _zip(files: list[tuple[str, bytes]]) -> bytes:
    """A zip with fixed times, so the same files always make the same bytes."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for path, data in sorted(files):
            info = zipfile.ZipInfo(path, (1980, 1, 1, 0, 0, 0))
            info.external_attr = 0o644 << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, data)
    return buffer.getvalue()


@operation(Download)
def console_skills_download(ctx: Context, p, req: Download) -> dict:
    ctx.require(p, "me:view")
    skill = _find(ctx, p, req.name)
    n = req.version or skill.get("latest")
    skill, row = _row(ctx, p, req.name, n) if n else (skill, None)
    if row is None:
        raise ContextgwError("not_found", f"No version of {req.name} to download.")
    files = [(f"{req.name}/{f['path']}", of(ctx).blob(skill["org"], f["sha"])) for f in row["files"]]
    return {"name": req.name, "version": row["version"], "zip": _zip(files), "org_id": skill["org"]}


def _recent_loads(ctx: Context, org: str) -> dict:
    """Loads in the last 7 days by skill name, read from the audit log and kept for ten seconds."""
    key = (ctx.cfg.audit, org)
    held = _recent.get(key)
    if held and time.monotonic() - held[0] < 10:
        return held[1]
    counted: dict[str, int] = {}
    for row in _loaded(ctx, org, 7)[0]:
        counted[row["name"]] = counted.get(row["name"], 0) + row["loads"]
    _recent[key] = (time.monotonic(), counted)
    return counted


def _loaded(ctx: Context, org: str, days: int) -> tuple[list[dict], list[dict]]:
    """Loads per skill, version and agent over the last days, from the audit log, newest first."""
    cutoff = datetime.now(UTC) - timedelta(days=days)
    rows: dict[tuple, dict] = {}
    for line in audit.newest(ctx.cfg.audit):
        try:
            when = datetime.fromisoformat(line["ts"])
        except (KeyError, ValueError):
            continue
        if when < cutoff:
            break
        if line.get("op") in LOADS and line.get("skill") and line.get("org") == org and not line.get("error"):
            row = rows.setdefault((line["skill"], line.get("version"), line.get("agent")), {
                "name": line["skill"], "version": line.get("version"), "agent": line.get("agent"), "loads": 0,
                "last_at": line["ts"]})
            row["loads"] += 1
    totals: dict[str, int] = {}
    for row in rows.values():
        totals[row["name"]] = totals.get(row["name"], 0) + row["loads"]
    return list(rows.values()), [{"name": n, "loads": c} for n, c in sorted(totals.items(), key=lambda x: -x[1])]


@operation(Days)
def console_skills_usage(ctx: Context, p, req: Days) -> dict:
    ctx.require(p, "audit:read")
    rows, by_skill = _loaded(ctx, _org(ctx, p), req.days)
    return {"rows": rows, "by_skill": by_skill}


# Delivery to agents: every load is audited with the skill, its version and the caller

def _record(ctx: Context, p: Principal, op: str, org: str, name: str, version: int | None, error=None) -> None:
    ctx._audit(request_id(), p, op, [], error=error, extra={"org": org, "skill": name, "version": version})


def _served(ctx: Context, p: Principal, name: str, version: int | None) -> tuple[dict, dict]:
    """A skill the caller may load and one of its versions that may be served; quarantined ones never are."""
    skill = _find(ctx, p, name)
    if name not in {s["name"] for s in offered(ctx, p)}:
        raise ContextgwError("not_found", f"No skill named {name} you may load.")
    n = version or skill.get("latest")
    if n is None:
        raise ContextgwError("forbidden", BLOCKED)
    row = of(ctx).version(skill["org"], name, n)
    if row is None:
        raise ContextgwError("not_found", f"No version {n} of {name}.")
    if row["state"] == "quarantined":
        raise ContextgwError("forbidden", BLOCKED)
    if row["state"] != "served":
        raise ContextgwError("not_found", f"No skill named {name} you may load.")
    return skill, row


@operation(Loading, audit=False)
def skills_list(ctx: Context, p, req: Loading) -> dict:
    found = offered(ctx, p)
    if req.index:
        files = []
        for s in found:
            row = of(ctx).version(s["org"], s["name"], s["latest"]) if s.get("latest") else None
            files += [{"uri": f"skill://{s['org']}/{s['name']}/{f['path']}", "digest": f["digest"], "size": f["size"]}
                      for f in (row or {"files": []})["files"]]
        return {"files": files}
    rows = of(ctx).org_versions(_org(ctx, p))
    page = [s for s in found if s.get("latest") and (not req.cursor or s["name"] > req.cursor)]
    chosen = page[:req.limit]
    return {"skills": [_summary(s, rows.get(s["name"], []), False) for s in chosen],
            "next_cursor": chosen[-1]["name"] if len(page) > req.limit else None}


@operation(Query_, audit=False)
def skills_search(ctx: Context, p, req: Query_) -> dict:
    allowed = {s["name"]: s for s in offered(ctx, p) if s.get("latest")}
    if not allowed:
        return {"skills": []}
    vector = ctx._embed(req.query, query=True)  # the reserved space is the organization's own; grants apply below
    hits = ctx.store.search(req.query, vector, [f"_skills:{_org(ctx, p)}"], [], None, max(req.top_k * 5, 50))
    out = [{"name": c.document_id, "description": allowed[c.document_id].get("description", ""),
            "latest": allowed[c.document_id]["latest"], "score": round(score, 4)}
           for c, score in hits if c.document_id in allowed]
    return {"skills": out[:req.top_k]}


@operation(Load, audit=False)
def skills_get(ctx: Context, p, req: Load) -> dict:
    org = _org(ctx, p)
    try:
        skill, row = _served(ctx, p, req.name, req.version)
    except ContextgwError as e:
        _record(ctx, p, "skills_get", org, req.name, req.version, e.code)
        raise
    _record(ctx, p, "skills_get", org, req.name, row["version"])
    out = _version_view(ctx, skill, row)
    if row["scan"].get("verdict") == "warn":
        out["notice"] = "This skill has open security warnings."
    return out


@operation(LoadFile, audit=False)
def skills_read_file(ctx: Context, p, req: LoadFile) -> dict:
    org = _org(ctx, p)
    try:
        if req.org not in (None, org):
            raise ContextgwError("not_found", f"No skill named {req.name} you may load.")
        skill, row = _served(ctx, p, req.name, req.version)
        entry = _entry(row, req.path, req.name)
    except ContextgwError as e:
        _record(ctx, p, "skills_read_file", org, req.name, req.version, e.code)
        raise
    _record(ctx, p, "skills_read_file", org, req.name, row["version"])
    return _content(req.path, of(ctx).blob(org, entry["sha"]), entry["digest"])


def skills_catalog(ctx: Context, p: Principal, req: dict) -> dict:
    """What a connecting agent is told: each skill it may load, one line each. Listing is not a load."""
    page = skills_list(ctx, p, {"limit": CATALOG_SKILLS})
    lines, more = [], bool(page["next_cursor"])
    for s in page["skills"]:
        line = f"- {s['name']}: {' '.join(s['description'].split())[:300]}"
        if sum(len(x) + 1 for x in lines) + len(line) > CATALOG_CHARS:
            more = True
            break
        lines.append(line)
    if not lines:
        return {"text": ""}
    head = "Skills you may load. Before a task one of them covers, call `get_skill` with its name and follow it:"
    return {"text": "\n".join([head, *lines, *(["more: call list_skills"] if more else [])])}


def skill_resources(ctx: Context, p: Principal, req: dict) -> dict:
    """Each skill the caller may load, as the address of its SKILL.md, for clients that show resources."""
    found, cursor = [], None
    while True:
        page = skills_list(ctx, p, {"cursor": cursor, "limit": 100})
        found += page["skills"]
        if not (cursor := page["next_cursor"]):
            break
    org = _org(ctx, ctx.tenancy.visible(p))
    return {"resources": [{"uri": f"skill://{org}/{s['name']}/SKILL.md", "name": s["name"],
                           "description": s["description"]} for s in found]}


def purge_org(ctx: Context, org_id: str) -> int:
    """An organization is deleted: its skills, their files and their search entries go."""
    from contextgw.extensions import profiles
    with ctx.pipeline.lock:
        ctx.store.drop(f"_skills:{org_id}")
    profiles.purge_org(ctx, org_id)
    return of(ctx).purge_org(org_id)


# MCP: tools, skill:// resources and a prompt

def mcp_tools(tool, call, mcp, ctx: Context) -> None:
    """The skills tools, resources and prompt, and the skills a connecting agent is told it may load."""
    import anyio
    from fastmcp.exceptions import ResourceError, ToolError
    from fastmcp.resources import TextResource
    from fastmcp.server.middleware import Middleware

    class Catalog(Middleware):
        """Names the caller's skills in the greeting, and lists each one's SKILL.md, through the same grants."""

        async def greet(self, result):
            """The greeting (initialize, or server/discover) with the caller's skills added to its instructions."""
            if result is None or isinstance(result, dict):
                return result
            try:
                text = (await anyio.to_thread.run_sync(call, skills_catalog))["text"]
            except (ToolError, RuntimeError):  # no caller or no skills scope: the greeting stays as it is
                return result
            return result.model_copy(update={"instructions": f"{result.instructions}\n\n{text}"}) if text else result

        async def on_initialize(self, context, call_next):
            return await self.greet(await call_next(context))

        async def on_discover(self, context, call_next):
            return await self.greet(await call_next(context))

        async def on_list_resources(self, context, call_next):
            listed = list(await call_next(context))
            try:
                found = (await anyio.to_thread.run_sync(call, skill_resources))["resources"]
            except (ToolError, RuntimeError):
                return listed
            return listed + [TextResource(uri=r["uri"], name=r["name"], description=r["description"] or None,
                                          mime_type="text/markdown", text="") for r in found]

    mcp.add_middleware(Catalog())

    Version = Annotated[int | None, Field(ge=1, description="A version number; omit for the latest")]
    Name = Annotated[str, Field(description="The skill's name, as list_skills shows it")]

    @tool(annotations=READ_ONLY, description=(
        "Use when asked to list skills, and at the start of a task: returns the organization's skills served by "
        "this gateway (not the skills on the user's computer), names and descriptions only. Then call get_skill."))
    def list_skills(cursor: Annotated[str | None, Field(description="next_cursor of the previous page")] = None,
                    limit: Annotated[int, Field(ge=1, le=100)] = 50) -> dict:
        return call(skills_list, cursor=cursor, limit=limit)

    @tool(annotations=READ_ONLY, description=(
        "Use when you need a skill for a task: returns ranked skills you may load, with a score. Then call "
        "get_skill with the best name."))
    def search_skills(query: Annotated[str, Field(description="What you need to do, in plain words")],
                      top_k: Annotated[int, Field(ge=1, le=20)] = 5) -> dict:
        return call(skills_search, query=query, top_k=top_k)

    @tool(annotations=READ_ONLY, description=(
        "Use to load one skill: returns its instructions, its file list and its security verdict. Follow the "
        "instructions, and call read_skill_file only for a file they point to."))
    def get_skill(name: Name, version: Version = None) -> dict:
        return call(skills_get, name=name, version=version)

    @tool(annotations=READ_ONLY, description=(
        "Use to read one file a loaded skill points to: returns its text, or base64 for a file that is not text. "
        "Take the path from get_skill."))
    def read_skill_file(name: Name, path: Annotated[str, Field(description="A path from the skill's file list")],
                        version: Version = None) -> dict:
        return call(skills_read_file, name=name, path=path, version=version)

    if insights is not None:
        insights.mcp_tools(tool, call)

    @mcp.resource("skill://index", mime_type="application/json")
    def skill_index() -> str:
        """Every file of every skill you may load, with its address, digest and size."""
        return json.dumps(call(skills_list, ResourceError, index=True)["files"])

    @mcp.resource("skill://{org}/{name}/{path*}")
    def skill_file(org: str, name: str, path: str) -> str | bytes:
        """A file of a skill you may load, addressed as skill://<organization>/<skill>/<path>."""
        found = call(skills_read_file, ResourceError, name=name, path=path, org=org)
        return found["content"] if found["encoding"] == "utf-8" else base64.b64decode(found["content"])

    @mcp.prompt(name="use_skill")
    def use_skill(name: str) -> str:
        """Load a skill by name and follow it."""
        found = call(skills_get, name=name)
        listing = "\n".join(f"- {f['path']} ({f['uri']})" for f in found["files"])
        return f"Follow this skill.\n\n{found['instructions']}\n\nFiles:\n{listing}"

# Routes

def mount(app, ctx: Context, P) -> None:
    api = APIRouter(prefix="/cx/v1/admin/console")
    Key = Annotated[str | None, Header(alias="Idempotency-Key")]

    @api.get("/skills")
    def list_all(p: P, q: str = "", state: Literal["active", "deleted"] = "active"):
        return console_skills_list(ctx, p, {"q": q, "state": state})

    @api.post("/skills/access")
    def check_access(p: P, req: CheckIn):
        return console_skills_check(ctx, p, req)

    @api.get("/skills/usage")
    def usage(p: P, days: Annotated[int, Query(ge=1, le=365)] = 30):
        return console_skills_usage(ctx, p, {"days": days})

    @api.post("/skills", status_code=201)
    def create(p: P, req: SkillIn, key: Key = None):
        return once(ctx, _org(ctx, p), key, lambda: console_skills_create(ctx, p, req))

    @api.post("/skills/import")
    def import_all(p: P, req: ImportIn):
        return console_skills_import(ctx, p, req)

    @api.get("/skills/{name}")
    def one(p: P, name: str):
        return console_skills_get(ctx, p, {"name": name})

    @api.delete("/skills/{name}")
    def remove(p: P, name: str, purge: bool = False):
        return console_skills_delete(ctx, p, {"name": name, "purge": purge})

    @api.post("/skills/{name}/versions")
    def add_version(p: P, name: str, req: NewVersion, key: Key = None):
        body = {"name": name, **req.model_dump()}
        return once(ctx, _org(ctx, p), key, lambda: console_skills_publish(ctx, p, body))

    @api.get("/skills/{name}/versions/{n}")
    def version(p: P, name: str, n: int):
        return console_skills_version(ctx, p, {"name": name, "version": n})

    @api.get("/skills/{name}/versions/{n}/files/{path:path}")
    def file(p: P, name: str, n: int, path: str):
        return console_skills_file(ctx, p, {"name": name, "version": n, "path": path})

    @api.post("/skills/{name}/rollback")
    def rollback(p: P, name: str, req: VersionBody):
        return console_skills_rollback(ctx, p, {"name": name, "version": req.version})

    @api.post("/skills/{name}/resume")
    def resume(p: P, name: str):
        return console_skills_resume(ctx, p, {"name": name})

    @api.put("/skills/{name}/access")
    def access(p: P, name: str, req: AccessIn):
        return console_skills_access(ctx, p, req.model_copy(update={"name": name}))

    @api.post("/skills/{name}/restore")
    def restore(p: P, name: str):
        return console_skills_restore(ctx, p, {"name": name})

    @api.get("/skills/{name}/download")
    def download(p: P, name: str, version: int | None = None):
        out = console_skills_download(ctx, p, {"name": name, "version": version})
        return Response(out["zip"], media_type="application/zip",
                        headers={"Content-Disposition": f'attachment; filename="{name}-v{out["version"]}.zip"'})

    app.include_router(api)

    for module in (skill_policy, insights):
        if module is not None and hasattr(module, "start_rescans"):
            module.start_rescans(ctx)
    if insights is not None and hasattr(insights, "mount"):
        insights.mount(app, ctx, P)
