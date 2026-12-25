# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Spaces and data sources managed from the console."""

import logging
import os
import re
import threading
from copy import deepcopy
from pathlib import Path
from typing import Annotated, Literal

import yaml
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints, model_validator

from contextgw.api.v1 import schemas as rq
from contextgw.core import plugins
from contextgw.core.config import Space, resolve_env
from contextgw.core.model import ContextgwError
from contextgw.extensions import console_groups as groups
from contextgw.extensions.connector_forms import FORMS, problems
from contextgw.guardrails import identity
from contextgw.guardrails.content import SecretsRedaction
from contextgw.providers.read_cache import file_text, forget_file
from contextgw.providers.resilience import public_url
from contextgw.providers.users import table
from contextgw.services import memory
from contextgw.services.context import LOCKED_GUARDRAILS, Context, operation

RESERVED = {memory.SPACE, "_versions"}
SpaceId = Annotated[str, StringConstraints(pattern=r"^[a-z0-9][a-z0-9-]{0,39}$")]
GRANT = re.compile(r"^(\*|(agent|user|group|role):[\w.@:-]+)$")  # role: only from a self-hosted sign-in's claims


def _grant(value: str) -> str:
    if not GRANT.match(value):
        raise ValueError(f'{value!r} is not "*" for everyone, agent:<name>, user:<email> or group:<name>')
    return value


Grant = Annotated[str, AfterValidator(_grant)]
Secret = Annotated[str, StringConstraints(pattern=r"^env:[A-Za-z_][A-Za-z0-9_]*$")]  # a variable name, never a value
WebUrl = Annotated[str, StringConstraints(pattern=r"^https?://\S+$")]
_lock = threading.Lock()
_syncing: set[str] = set()  # spaces a sync started here is running for


def sync_soon(ctx: Context, space_id: str, force: bool = False) -> None:
    """Sync one space in the background, noting while it runs, so agents can ask whether it is done."""
    def run():
        _syncing.add(space_id)
        try:
            ctx.pipeline.sync(force=force, spaces=[space_id])
        finally:
            _syncing.discard(space_id)
    threading.Thread(target=run, daemon=True).start()


class Source(BaseModel):
    model_config = ConfigDict(extra="forbid")


class UploadSource(Source):
    """Files people upload into this space in the console, kept in folders there."""
    type: Literal["upload"]


class FilesSource(Source):
    type: Literal["files"]
    path: Annotated[str, StringConstraints(min_length=1)]


class GitHubSource(Source):
    type: Literal["github"]
    repo: Annotated[str, StringConstraints(pattern=r"^[\w.-]+/[\w.-]+$")]
    path: str = ""
    ref: Annotated[str, StringConstraints(min_length=1)] = "main"
    token: Secret | None = None


class ConfluenceSource(Source):
    type: Literal["confluence"]
    base_url: WebUrl
    space_key: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_~-]+$")]
    user: str | None = None
    token: Secret | None = None


class JsonSource(Source):
    type: Literal["json"]
    name: SpaceId  # sync tracks deletions per source name, so each JSON source in a space needs its own
    url: WebUrl
    items: str = "$[*]"
    fields: dict[str, str] = {}
    headers: dict[str, Secret] = {}


class GitLabSource(Source):
    type: Literal["gitlab"]
    project: Annotated[str, StringConstraints(pattern=r"^[\w.-]+(/[\w.-]+)+$")]
    path: str = ""
    ref: Annotated[str, StringConstraints(min_length=1)] = "main"
    base_url: WebUrl = "https://gitlab.com"
    token: Secret | None = None


class JiraSource(Source):
    type: Literal["jira"]
    base_url: WebUrl
    project: Annotated[str, StringConstraints(pattern=r"^[A-Z][A-Z0-9_]+$")]
    user: Annotated[str, StringConstraints(min_length=1)]
    token: Secret


class NotionSource(Source):
    type: Literal["notion"]
    token: Secret


class SlackSource(Source):
    type: Literal["slack"]
    channels: list[Annotated[str, StringConstraints(pattern=r"^[A-Z0-9]+$")]] = Field(min_length=1, max_length=50)
    token: Secret
    days: int = Field(90, ge=1, le=3650)


class SitemapSource(Source):
    type: Literal["sitemap"]
    url: WebUrl
    include: str = ""


class CatalogSource(BaseModel):
    """Any other built-in connector, by its type; test_source names a setting that is missing or unknown."""
    model_config = ConfigDict(extra="allow")
    type: Literal[tuple(FORMS)]

    @model_validator(mode="after")
    def _settings(self):
        if found := problems({"type": self.type, **(self.model_extra or {})}):
            raise ValueError("; ".join(found))
        return self


AnySource = Annotated[UploadSource | FilesSource | GitHubSource | ConfluenceSource | JsonSource | GitLabSource
                      | JiraSource | NotionSource | SlackSource | SitemapSource | CatalogSource,
                      Field(discriminator="type")]


class SpaceConfig(rq.Request):
    space_id: SpaceId
    name: rq.Text
    description: str = ""
    read: list[Grant] = Field(min_length=1)
    write: list[Grant] = []
    chunker: Literal["headings", "whole", "code"] = "headings"
    chunk_size: int | None = Field(None, ge=200, le=20000)  # characters per chunk; none keeps the chunker's own
    chunk_overlap: int | None = Field(None, ge=0, le=5000)  # characters repeated between neighbouring chunks
    sources: list[AnySource] = []
    inherited: list[int] = []  # for a values.yaml space: which of its own sources to keep, by position
    guardrails: list[rq.Text] = Field([], max_length=20)  # content guardrails turned on for this space
    guardrails_off: list[rq.Text] = Field([], max_length=20)  # gateway guardrails this space skips


class SourceTest(rq.Request):
    source: AnySource


class SourceConnect(rq.Request):
    space_id: rq.Text
    source: AnySource


class SpaceRef(rq.Request):
    space_id: rq.Text


class SpaceSync(rq.Request):
    space_id: rq.Text
    force: bool = False  # re-index unchanged documents too


class SourceChange(rq.Request):
    space_id: rq.Text
    name: rq.Text  # the source's type, or a JSON source's own name
    changes: dict = Field(min_length=1)  # settings to change; its type stays


class SourceRef(rq.Request):
    space_id: rq.Text
    name: rq.Text  # the source's type, or a JSON source's own name


# The console's own spaces file

def read_file(path: str) -> dict:
    """Everything the console has saved in `path`; readable before the gateway is built (see console_models)."""
    text = file_text(Path(path))  # kept while the file is unchanged, since the data folder may be a slow disk
    return (yaml.safe_load(text) or {}) if text is not None else {}


def _file(ctx: Context) -> dict:
    """Everything the console has saved: its spaces, and settings such as the guardrail chain."""
    return read_file(ctx.cfg.console_spaces_file)


def _save(ctx: Context, data: dict) -> None:
    path = Path(ctx.cfg.console_spaces_file)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(yaml.safe_dump(data, sort_keys=False))
    os.replace(temporary, path)  # readers never see half a file
    forget_file(path)


def _read(ctx: Context) -> dict[str, dict]:
    """The spaces the console saved, each with the organization it belongs to."""
    return _file(ctx).get("spaces", {})


def move_space(ctx: Context, space_id: str, org_id: str) -> None:
    """Move a space to another organization: its id, grants and documents stay as they are."""
    from dataclasses import replace

    with _lock:
        ctx.cfg.spaces = {**ctx.cfg.spaces, space_id: replace(ctx.cfg.spaces[space_id], org=org_id)}
        stored = _read(ctx)
        if space_id in stored:
            _write(ctx, {**stored, space_id: {**stored[space_id], "org": org_id}})


def _write(ctx: Context, spaces: dict[str, dict]) -> None:
    _save(ctx, {**_file(ctx), "spaces": spaces})


def setting(ctx: Context, key: str, default=None):
    """A console setting saved earlier, such as `guardrails`; `default` when it was never changed."""
    return _file(ctx).get("settings", {}).get(key, default)


def save_setting(ctx: Context, key: str, value) -> None:
    with _lock:
        data = _file(ctx)
        _save(ctx, {**data, "settings": {**data.get("settings", {}), key: value}})


def removed(ctx: Context) -> list[str]:
    """Starting spaces deleted in the console, which can be restored."""
    return sorted(sid for sid, config in _read(ctx).items() if config.get("deleted") and sid in _yaml(ctx))


def managed(ctx: Context) -> set[str]:
    """Ids of the spaces the console created (not values.yaml spaces it overrides)."""
    return {sid for sid in _read(ctx) if sid not in _yaml(ctx)}


def _yaml(ctx: Context) -> dict[str, Space]:
    """The spaces exactly as values.yaml defines them, captured before any console override applies."""
    if not hasattr(ctx, "_yaml_spaces"):
        ctx._yaml_spaces = {sid: deepcopy(space) for sid, space in ctx.cfg.spaces.items()}
    return ctx._yaml_spaces


def yaml_sources(space: Space) -> list[dict]:
    """A values.yaml space's own sources in order: its folder first, then its connectors (as loaded, so never shown)."""
    return ([{"type": "files", "path": space.path}] if space.path else []) + list(space.connectors)


def _source_name(spec: dict) -> str:
    """The name sync files a source's documents under: the type, or a JSON source's own name."""
    return spec.get("name") if spec.get("type") == "json" else spec.get("type")


def _first_setting(connector: dict) -> str | None:
    """Where a built-in connector reads from: its first plain setting that is filled in."""
    form = FORMS.get(connector.get("type"), {"fields": []})
    filled = (f["key"] for f in form["fields"] if f["kind"] == "text" and connector.get(f["key"]))
    return next((str(connector[key]) for key in filled), None)


def describe_source(connector: dict) -> dict:
    """A connector as the console shows it: its type and where it reads from, never its credentials."""
    target = {"github": lambda c: c.get("repo"), "confluence": lambda c: f"{c.get('base_url')} ({c.get('space_key')})",
              "json": lambda c: c.get("url"), "files": lambda c: c.get("path"),
              "gitlab": lambda c: c.get("project"), "jira": lambda c: f"{c.get('base_url')} ({c.get('project')})",
              "notion": lambda c: "Pages shared with the integration", "sitemap": lambda c: c.get("url"),
              "slack": lambda c: ", ".join(c.get("channels", [])),
              "github-issues": lambda c: c.get("repo"),
              "sharepoint": lambda c: c.get("site") or c.get("user") or c.get("drive"),
              "google-drive": lambda c: c.get("folder") or c.get("drive"),
              "s3": lambda c: f"s3://{c.get('bucket')}/{c.get('prefix', '')}",
              "zendesk": lambda c: c.get("base_url"),
              "upload": lambda c: "Uploaded in the console"}
    where = target.get(_name(connector), lambda c: _first_setting(c))(connector)
    return {"type": _name(connector), "target": public_url(str(where)) if where else None}


# Applying a space

def _folder(ctx: Context, path: str) -> str:
    """A source folder, resolved inside `console.files_root`; anything outside it is refused."""
    root = Path(ctx.cfg.console_files_root).resolve()
    folder = (root / path).resolve()
    if not folder.is_relative_to(root):
        raise ContextgwError("invalid_request", f"folders must be inside {root}")
    if not folder.is_dir():
        raise ContextgwError("invalid_request", f"no folder at {path}")
    return str(folder)


def uploads(ctx: Context, space_id: str) -> Path:
    """The folder that holds a space's uploaded files."""
    return Path(ctx.cfg.console_uploads_dir) / space_id


def _connector(ctx: Context, source: dict, space_id: str | None = None) -> dict:
    """A source as the pipeline's connector spec."""
    spec = resolve_env(dict(source))
    if spec["type"] == "files":
        spec["path"] = _folder(ctx, source["path"])
    if spec["type"] == "upload":
        folder = uploads(ctx, space_id or "_test")
        folder.mkdir(parents=True, exist_ok=True)
        spec.update(path=str(folder), space_id=space_id or "")
    return spec


def _check(ctx: Context, config: SpaceConfig) -> None:
    """One source per kind, except JSON sources with distinct names: sync tracks deletions per source name."""
    original = _yaml(ctx).get(config.space_id)
    own = yaml_sources(original) if original else []
    if any(i < 0 or i >= len(own) for i in config.inherited):
        raise ContextgwError("invalid_request", "inherited names a source this space did not start with")
    names = [_source_name(own[i]) for i in sorted(set(config.inherited))]
    names += [s.name if isinstance(s, JsonSource) else s.type for s in config.sources]
    if len(names) != len(set(names)):
        raise ContextgwError("invalid_request",
                             "each source in a space needs its own name; JSON sources need distinct names")
    locked = set(config.guardrails_off) & LOCKED_GUARDRAILS
    if locked:
        names = ", ".join(sorted(locked))
        raise ContextgwError("invalid_request", f"{names} always runs and cannot be turned off for a space")
    for name in config.guardrails:  # loaded now, so a missing module fails the save instead of a later search
        try:
            plugins.load("guardrail", name)
        except (ImportError, ValueError) as e:
            raise ContextgwError("invalid_request", f"guardrail '{name}' cannot run here: {e}") from None


def chunker_spec(config: dict):
    """A space's chunker as a plugin spec: its name, or with its sizes when the console set them."""
    sizes = {key: config[field] for key, field in (("max_chars", "chunk_size"), ("overlap", "chunk_overlap"))
             if config.get(field) is not None}
    name = config.get("chunker", "headings")
    return {"type": name, **sizes} if sizes else name


def _apply(ctx: Context, config: dict) -> None:
    """Make a space live: configuration, chunker, then a background sync."""
    sid = config["space_id"]
    original = _yaml(ctx).get(sid)
    own = yaml_sources(original) if original else []
    kept = sorted(set(config.get("inherited", [])))
    path = original.path if original and original.path and 0 in kept else None  # the folder is always first
    connectors = [own[i] for i in kept if not (path and i == 0)]
    connectors += [_connector(ctx, s, sid) for s in config.get("sources", [])]
    before = ctx.cfg.spaces.get(sid)
    trust = before.trust if before else "internal"  # set in values.yaml only
    saved = config.get("org") if config.get("org") in ctx.cfg.orgs else None  # one gone since is the default's
    org = before.org if before else saved or ctx.cfg.default_org  # only move_space changes it
    space = Space(sid, config["name"], config.get("description", ""), list(config["read"]),
                  list(config.get("write", [])), path, connectors, chunker_spec(config),
                  list(config.get("guardrails", [])), list(config.get("guardrails_off", [])), trust,
                  before.audit_retention_days if before else None, org=org)
    ctx.cfg.spaces = {**ctx.cfg.spaces, sid: space}  # a new dict: requests iterating the old one are never disturbed
    if before:  # a disconnected source's documents go with it; sync only prunes within sources it still reads
        now = {_source_name(s) for s in yaml_sources(ctx.cfg.spaces[sid])}
        with ctx.pipeline.lock:
            for gone in {_source_name(s) for s in yaml_sources(before)} - now:
                for document_id in ctx.store.documents(sid, gone):
                    ctx.store.delete_document(sid, document_id)
    ctx.pipeline.chunkers[sid] = plugins.load("chunker", ctx.cfg.spaces[sid].chunker)
    ctx.pipeline.changed()
    ctx.pipeline.rescan()  # the space's own guardrails may have changed
    sync_soon(ctx, sid)


def load(ctx: Context) -> None:
    """At startup: bring back the spaces the console created or changed, and drop the values.yaml spaces it removed."""
    _yaml(ctx)  # capture values.yaml before anything overrides it
    for config in _read(ctx).values():
        try:
            if config.get("deleted"):
                ctx.cfg.spaces = {k: v for k, v in ctx.cfg.spaces.items() if k != config["space_id"]}
                ctx.pipeline.chunkers.pop(config["space_id"], None)
                continue
            _apply(ctx, config)
        except ContextgwError as e:
            logging.getLogger("contextgw").warning("console space %s not loaded: %s", config.get("space_id"), e.message)


# Operations

def _require_spaces(ctx: Context, p, space_id: str | None = None) -> None:
    """Creating spaces and connecting sources: admins, and agents whose token has cx:spaces or cx:*."""
    if not identity.manages_spaces(p):
        raise ContextgwError("forbidden", "managing spaces needs an admin or developer, or an agent token with the "
                             "Create spaces permission; ask an admin for it")
    if space_id and space_id in ctx.cfg.spaces:
        ctx.space(p, space_id)
        if not identity.is_admin(p) and not ctx.policy.allows(p, space_id, "write"):
            raise ContextgwError("forbidden", f"you cannot change space '{space_id}'; ask an admin for write access")


def _own_source(ctx: Context, p, source: dict) -> None:
    """A customer never connects a folder on the gateway, nor reads one of the gateway's environment variables."""
    if not groups.tenant(ctx, p):
        return
    if source.get("type") == "files":
        raise ContextgwError("invalid_request", "folders on the gateway are not available here; use uploads or a "
                             "connector")
    if resolve_env(source) != source:  # an env:NAME reference somewhere in its settings
        raise ContextgwError("invalid_request", "tokens cannot be saved here yet; connect a source that needs none")


@operation(SpaceConfig)
def console_create_space(ctx: Context, p, req: SpaceConfig) -> dict:
    _require_spaces(ctx, p)
    req = req.model_copy(update={"inherited": []})  # a new space has no values.yaml sources to keep
    _check(ctx, req)
    org = ctx.tenancy.org_of(p)
    groups.check_grants(ctx, p, org, [*req.read, *req.write])
    ctx.tenancy.within(p, "spaces", lambda: sum(s.org == org for s in ctx.cfg.spaces.values()))
    for source in req.sources:
        ctx.tenancy.connector(p, source.type)
        _own_source(ctx, p, source.model_dump())
    with _lock:
        if req.space_id in ctx.cfg.spaces or req.space_id in RESERVED:
            raise ContextgwError("invalid_request", f"a space '{req.space_id}' already exists")
        config = {**req.model_dump(), "org": org}
        if not identity.is_admin(p):  # whoever makes a space may use and change it
            mine = [f"agent:{p.agent}", *([f"user:{p.user}"] if p.user else [])]
            config["read"] = [*config["read"], *[g for g in mine if g not in config["read"]]]
            config["write"] = [*config["write"], *[g for g in mine if g not in config["write"]]]
        _apply(ctx, config)
        _write(ctx, {**_read(ctx), req.space_id: config})
    return {"space_id": req.space_id, "created": True}


@operation(SpaceConfig)
def console_update_space(ctx: Context, p, req: SpaceConfig) -> dict:
    """Change a space. For a values.yaml space the change is saved as an override; values.yaml is left as it is."""
    ctx.require_space(p, "spaces:manage", req.space_id)
    space = ctx.space(p, req.space_id)
    groups.check_grants(ctx, p, space.org, [*req.read, *req.write], [*space.read, *space.write])
    _update(ctx, req)
    return {"space_id": req.space_id, "updated": True}


class SpacePerson(rq.Request):
    space_id: rq.Text
    person: Annotated[str, StringConstraints(pattern=r"^[\w.-]{1,128}$")]  # the id the Users page lists
    role: Literal["reader", "editor"] | None = None  # none takes the person's access to the space away


def _subject(person: dict) -> str:
    """How a person is named in a grant: by what their sessions and tokens are issued to."""
    return person.get("subject") or person.get("email") or person["sub"]


def _person_grants(person: dict) -> tuple[str, str]:
    return f"agent:{_subject(person)}", f"user:{_subject(person)}"


@operation(SpaceRef)
def console_space_people(ctx: Context, p, req: SpaceRef) -> dict:
    """Who is given a space by name, with the role each has, and every grant that is not a known person."""
    ctx.require_space(p, "spaces:people", req.space_id)
    space = ctx.space(p, req.space_id)
    named, matched, everyone = [], set(), table(ctx.cfg, "users").all()
    for uid, person in everyone.items():
        direct, _ = _person_grants(person)
        role = "editor" if direct in space.write else "reader" if direct in space.read else None
        if role:
            matched |= set(_person_grants(person))
            named.append({"id": uid, "email": person.get("email"), "name": person.get("name"), "role": role,
                          "status": person.get("status")})
    known = [{"id": uid, "email": u.get("email"), "name": u.get("name"), "status": u.get("status")}
             for uid, u in everyone.items() if u.get("status") == "active"]
    by_name = lambda x: (x["email"] or x["name"] or x["id"]).lower()  # noqa: E731
    return {"space_id": req.space_id, "people": sorted(named, key=by_name),
            "others": sorted({g for g in (*space.read, *space.write) if g not in matched}),
            "known": sorted(known, key=by_name)}


@operation(SpacePerson)
def console_space_person(ctx: Context, p, req: SpacePerson) -> dict:
    """Give a named person reader or editor access to a space, or take it away, as grants."""
    ctx.require_space(p, "spaces:people", req.space_id)
    ctx.space(p, req.space_id)
    person = table(ctx.cfg, "users").get(req.person)
    if person is None:
        raise ContextgwError("not_found", "no such person")
    direct, delegated = _person_grants(person)
    config = _current(ctx, req.space_id)
    read = [g for g in config["read"] if g not in (direct, delegated)]
    write = [g for g in config.get("write", []) if g not in (direct, delegated)]
    if req.role:
        read += [direct, delegated]
        if req.role == "editor":
            write += [direct, delegated]
    if not read:
        raise ContextgwError("invalid_request", "a space needs at least one reader: add someone else first")
    _update(ctx, SpaceConfig.model_validate({**config, "read": read, "write": write}))
    return {"space_id": req.space_id, "person": req.person, "role": req.role}


def _update(ctx: Context, req: SpaceConfig) -> None:
    _check(ctx, req)
    with _lock:
        stored = _read(ctx)
        if req.space_id not in ctx.cfg.spaces:
            raise ContextgwError("not_found", f"space '{req.space_id}' not found")
        config = {**req.model_dump(), "org": ctx.cfg.spaces[req.space_id].org}
        _apply(ctx, config)
        _write(ctx, {**stored, req.space_id: config})


def _current(ctx: Context, space_id: str) -> dict:
    """A space's setup as the console saves it: as saved, else from values.yaml with all its own sources kept."""
    stored = _read(ctx).get(space_id)
    if stored and not stored.get("deleted"):
        return deepcopy(stored)
    space = ctx.cfg.spaces.get(space_id)
    if space is None:
        raise ContextgwError("not_found", f"space '{space_id}' not found")
    chunker = space.chunker if isinstance(space.chunker, dict) else {"type": space.chunker or "headings"}
    return {"space_id": space_id, "name": space.name, "description": space.description,
            "read": list(space.read),
            "write": list(space.write), "chunker": chunker["type"], "chunk_size": chunker.get("max_chars"),
            "chunk_overlap": chunker.get("overlap"), "sources": [],
            "inherited": list(range(len(yaml_sources(space)))), "guardrails": [_name(g) for g in space.guardrails],
            "guardrails_off": list(space.guardrails_off)}


def _name(spec) -> str:
    return spec if isinstance(spec, str) else spec.get("type", "")


@operation(rq.Empty)
def console_connector_types(ctx: Context, p, req) -> dict:
    """The built-in connectors the Add connector form offers, with the settings each takes."""
    _require_spaces(ctx, p)
    ordered = sorted(FORMS.items(), key=lambda item: item[1]["label"].lower())
    return {"types": [{"type": name, **form} for name, form in ordered]}


@operation(SourceConnect)
def console_connect_source(ctx: Context, p, req: SourceConnect) -> dict:
    """Connect a source to a space, or replace the one of the same name, then sync the space in the background."""
    _require_spaces(ctx, p, req.space_id)
    ctx.tenancy.connector(p, req.source.type)
    _own_source(ctx, p, req.source.model_dump())
    return {"space_id": req.space_id, "source": _connect(ctx, req.space_id, req.source.model_dump()),
            "connected": True}


def _connect(ctx: Context, space_id: str, added: dict) -> str:
    """Connect a source, replacing the one of the same name, once its connector loads here. Returns its name."""
    try:  # loaded now, so a connector whose module is missing fails here instead of in a later sync
        plugins.load("connector", _connector(ctx, added, space_id))
    except ImportError:
        raise ContextgwError("invalid_request", f"the {added['type']} source is not available here") from None
    except (ValueError, TypeError) as e:
        raise ContextgwError("invalid_request", f"the {added['type']} source cannot start: {e}") from None
    config = _current(ctx, space_id)
    name = _source_name(added)
    config["sources"] = [s for s in config.get("sources", []) if _source_name(s) != name] + [added]
    _update(ctx, SpaceConfig.model_validate(config))
    return name


@operation(SourceChange)
def console_update_source(ctx: Context, p, req: SourceChange) -> dict:
    """Change some of a source's settings, keeping the rest as saved; secrets still only as env:NAME references."""
    _require_spaces(ctx, p, req.space_id)
    saved = next((s for s in stored_sources(ctx, req.space_id) if _source_name(s) == req.name), None)
    if saved is None:
        raise ContextgwError("not_found", f"space '{req.space_id}' has no source '{req.name}' that can be changed "
                             "here; list_sources names them")
    if "type" in req.changes and req.changes["type"] != saved["type"]:
        raise ContextgwError("invalid_request", "a source's type cannot change; connect a new source instead")
    changed = SourceTest.model_validate({"source": {**saved, **req.changes}}).source.model_dump()
    _own_source(ctx, p, changed)
    if _source_name(changed) != req.name:
        raise ContextgwError("invalid_request", "a JSON source's name cannot change; connect a new source instead")
    _connect(ctx, req.space_id, changed)
    return {"space_id": req.space_id, "source": req.name, "updated": True}


@operation(SpaceRef)
def console_list_sources(ctx: Context, p, req: SpaceRef) -> dict:
    """A space's sources: each one's name, type and where it reads from, never its credentials."""
    _require_spaces(ctx, p, req.space_id)
    space = ctx.cfg.spaces.get(req.space_id)
    if space is None:
        raise ContextgwError("not_found", f"space '{req.space_id}' not found")
    added = {_source_name(s) for s in stored_sources(ctx, req.space_id)}
    status = ctx.sync_shown(p, req.space_id) or {}
    failed = set(status.get("failed_connectors") or [])
    listed = [{**describe_source(s), "name": _source_name(s), "added_by": "console" if _source_name(s) in added
               else "gateway", "failed": _source_name(s) in failed} for s in yaml_sources(space)]
    return {"space_id": req.space_id, "sources": listed, "syncing": req.space_id in _syncing,
            "last_sync": status or None}


@operation(SpaceSync)
def console_sync_space(ctx: Context, p, req: SpaceSync) -> dict:
    """Sync one space from its sources now, in the background; `force` re-indexes unchanged documents too."""
    _require_spaces(ctx, p, req.space_id)
    if req.space_id not in ctx.cfg.spaces:
        raise ContextgwError("not_found", f"space '{req.space_id}' not found")
    sync_soon(ctx, req.space_id, req.force)
    return {"space_id": req.space_id, "accepted": True, "force": req.force, "syncing": True}


@operation(SourceRef)
def console_disconnect_source(ctx: Context, p, req: SourceRef) -> dict:
    """Disconnect a source from a space; the documents it brought in are removed with it."""
    _require_spaces(ctx, p, req.space_id)
    config = _current(ctx, req.space_id)
    sources = [s for s in config.get("sources", []) if _source_name(s) != req.name]
    original = _yaml(ctx).get(req.space_id)
    own = yaml_sources(original) if original else []
    kept = [i for i in config.get("inherited", []) if i < len(own) and _source_name(own[i]) != req.name]
    if len(sources) == len(config.get("sources", [])) and len(kept) == len(config.get("inherited", [])):
        raise ContextgwError("not_found", f"space '{req.space_id}' has no source '{req.name}'")
    _update(ctx, SpaceConfig.model_validate({**config, "sources": sources, "inherited": kept}))
    return {"space_id": req.space_id, "source": req.name, "connected": False}


@operation(SpaceRef)
def console_delete_space(ctx: Context, p, req: SpaceRef) -> dict:
    """Remove a console space and every document in it."""
    ctx.require(p, "spaces:delete")
    ctx.space(p, req.space_id)
    with _lock:
        stored = _read(ctx)
        if req.space_id not in ctx.cfg.spaces:
            raise ContextgwError("not_found", f"space '{req.space_id}' not found")
        with ctx.pipeline.lock:  # every version too, so a space made later with this id starts empty and unpinned
            ctx.store.drop(req.space_id)
        ctx.pipeline.changed()
        ctx.cfg.spaces = {k: v for k, v in ctx.cfg.spaces.items() if k != req.space_id}
        ctx.pipeline.chunkers.pop(req.space_id, None)
        stored.pop(req.space_id, None)
        if req.space_id in _yaml(ctx):  # values.yaml still lists it, so remember that it was removed
            stored[req.space_id] = {"space_id": req.space_id, "deleted": True}
        _write(ctx, stored)
    ctx.pipeline.changed()
    return {"space_id": req.space_id, "deleted": True}


@operation(SpaceRef)
def console_reset_space(ctx: Context, p, req: SpaceRef) -> dict:
    """Undo the console's changes to a values.yaml space: it goes back to exactly what values.yaml says, and syncs."""
    ctx.require_space(p, "spaces:manage", req.space_id)
    if req.space_id in ctx.cfg.spaces:
        ctx.space(p, req.space_id)
    with _lock:
        original = _yaml(ctx).get(req.space_id)
        if original is None:
            raise ContextgwError("invalid_request",
                          f"space '{req.space_id}' was created in the console, so it has no starting setup to reset to")
        stored = _read(ctx)
        stored.pop(req.space_id, None)
        _write(ctx, stored)
        ctx.cfg.spaces = {**ctx.cfg.spaces, req.space_id: deepcopy(original)}
        ctx.pipeline.chunkers[req.space_id] = plugins.load("chunker", original.chunker)
    ctx.pipeline.changed()
    sync_soon(ctx, req.space_id)
    return {"space_id": req.space_id, "reset": True}


@operation(SourceTest)
def console_test_source(ctx: Context, p, req: SourceTest) -> dict:
    """Try a source without saving it: the first few documents it lists, or why it failed."""
    _require_spaces(ctx, p)
    ctx.tenancy.connector(p, req.source.type)
    _own_source(ctx, p, req.source.model_dump())
    try:
        connector = plugins.load("connector", _connector(ctx, req.source.model_dump()))
        found = []
        for doc in connector.list_changes():
            found.append({"document_id": doc.document_id, "title": doc.title})
            if len(found) == 5:
                break
    except ContextgwError:
        raise
    except Exception as e:  # a source's error can quote a credentialed URL, so it is redacted
        reason = SecretsRedaction().apply(public_url(str(e) or "the source could not be reached"))[0]
        return {"ok": False, "error": reason, "documents": []}
    return {"ok": True, "documents": found}


def stored_sources(ctx: Context, space_id: str) -> list[dict]:
    """The sources the console added to a space, as saved (env references, never secrets), for editing."""
    return (_read(ctx).get(space_id) or {}).get("sources", [])


def inherited(ctx: Context, space_id: str) -> tuple[list[dict], list[int], bool]:
    """For a values.yaml space: its own sources, which of them are kept, and whether the console has changed it."""
    original = _yaml(ctx).get(space_id)
    if original is None:
        return [], [], False
    own = yaml_sources(original)
    config = _read(ctx).get(space_id)
    if config is None:
        return own, list(range(len(own))), False
    return own, sorted(set(config.get("inherited", []))), True


# MCP tools, for agents

def mcp_tools(tool, call, hosted: bool = False) -> None:
    """Tools to create spaces and connect sources, with the console's own checks; `hosted` words them for customers."""
    forms = '"*" for everyone, or agent:<name> (a registered agent), user:<email> or group:<name>'
    secrets = ("Tokens cannot be saved here yet, so use a source that needs none, such as a public repository or "
               "site; folders on the gateway (files) are not available" if hosted
               else "Secrets only as env:NAME, an environment variable on the gateway")
    Source = Annotated[AnySource, Field(description=f"The source: its type and settings. {secrets}.")]
    Name = Annotated[str, Field(description="The source's type, or a JSON source's name, as list_sources shows it")]
    Space = Annotated[str, Field(description="The space's id, as list_spaces shows it")]
    plan = " Your plan sets how many spaces your organization may have." if hosted else ""

    @tool(annotations={"readOnlyHint": True, "openWorldHint": True}, description=(
        "Use before create_space or connect_source to check a source: returns ok and the first five documents it "
        "lists, or why it failed. Nothing is saved."))
    def test_source(source: Source) -> dict:
        return call(console_test_source, source=source.model_dump())

    @tool(description=(
        "Only when asked to create a space: makes it with these readers, writers and sources, and adds you to both "
        "unless you are an admin. Returns its space_id; it syncs in the background, and list_sources shows the sync."
        f"{plan}"))
    def create_space(space_id: Annotated[str, Field(description="Lowercase letters, digits and dashes, at most 40, "
                                                    "starting with a letter or digit")],
                     name: Annotated[str, Field(description="The name people see")],
                     read: Annotated[list[str], Field(min_length=1, description=f"Who may read it: {forms}")],
                     write: Annotated[list[str] | None, Field(description="Who may add and change documents, in the "
                                                              "same forms; default only you and admins")] = None,
                     description: Annotated[str, Field(description="What it holds, so agents can choose it")] = "",
                     sources: Annotated[list[Source] | None, Field(description="Sources to connect now")] = None
                     ) -> dict:
        return call(console_create_space, space_id=space_id, name=name, description=description, read=read,
                    write=write or [], sources=[s.model_dump() for s in sources or []])

    @tool(description=(
        "Only when asked to connect a source to a space you may change; it replaces a source of the same name. "
        "Returns the source's name; the space syncs in the background, and list_sources shows the sync."))
    def connect_source(space_id: Space, source: Source) -> dict:
        return call(console_connect_source, space_id=space_id, source=source.model_dump())

    @tool(annotations={"readOnlyHint": True, "idempotentHint": True, "openWorldHint": False}, description=(
        "Use to see a space's sources and sync: each source's name, type, where it reads from (never credentials) "
        "and whether it failed, whether a sync is running, and the last sync. Then update_source or sync_space."))
    def list_sources(space_id: Space) -> dict:
        return call(console_list_sources, space_id=space_id)

    @tool(description=(
        "Use when a space's sources have changed and it should catch up now: starts a sync in the background and "
        "returns at once. list_sources shows when it is done."))
    def sync_space(space_id: Space,
                   force: Annotated[bool, Field(description="Re-index unchanged documents too")] = False) -> dict:
        return call(console_sync_space, space_id=space_id, force=force)

    @tool(description=(
        "Only when asked to change a source connected here: changes those settings, keeps the rest, and the space "
        "syncs in the background. Its type and a JSON source's name cannot change; connect a new source instead."))
    def update_source(space_id: Space, name: Name,
                      changes: Annotated[dict, Field(description="Only the settings to change")]) -> dict:
        return call(console_update_source, space_id=space_id, name=name, changes=changes)

    @tool(annotations={"destructiveHint": True}, description=(
        "Only when asked to remove a source from a space: the documents it brought in are removed with it."))
    def disconnect_source(space_id: Space, name: Name) -> dict:
        return call(console_disconnect_source, space_id=space_id, name=name)
