# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Core types: principals, documents, chunks, errors, and the plugin interfaces that let components be swapped."""

from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field
from http import HTTPStatus
from typing import Protocol
from uuid import uuid4

VERSION = "0.14.11"  # this product
ISO = "%Y-%m-%dT%H:%M:%SZ"  # timestamp format of stored metadata, always UTC
ROOT = "root"  # the organization every space and token belongs to unless it names another

STATUS = {"invalid_request": 400, "unauthenticated": 401, "forbidden": 403, "not_found": 404,
          "rate_limited": 429, "internal": 500, "unavailable": 503, "quota_exceeded": 429, "plan_required": 402,
          "org_suspended": 403, "conflict": 409}


def request_id() -> str:
    return f"req_{uuid4().hex[:12]}"


class ContextgwError(Exception):
    """An error with a stable code, serialised identically by every binding as RFC 9457 problem details."""

    def __init__(self, code: str, message: str, headers: dict[str, str] | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = STATUS[code]
        self.request_id = request_id()
        self.headers = headers or {}

    def body(self) -> dict:
        """Problem details (`type`, `title`, `status`, `detail`), with `code` and `request_id` as extension members."""
        return {"type": "about:blank", "title": HTTPStatus(self.status).phrase,
                "status": self.status, "detail": self.message, "code": self.code, "request_id": self.request_id,
                "error": {"code": self.code, "message": self.message, "request_id": self.request_id}}


@dataclass
class Org:
    """An organization: a customer's own set of spaces, tokens and agents, one inside another through `parent`."""

    org_id: str
    name: str = ""
    description: str = ""
    parent: str | None = None
    logo_url: str = ""
    status: str = "active"  # active | suspended: a suspended organization refuses every call and keeps its data
    managed: bool = False  # declared by a control plane, so the console cannot edit or delete it
    plan: dict = field(default_factory=dict)  # what a control plane lets it use: id, name, limits, features, models
    owner: str = ""  # the person whose sign-in made this tenant's top organization: their users-table key
    created_at: str = ""  # when it was made, ISO 8601 UTC; empty for one made before this was kept
    origin: str = ""  # signup | console | control | config: what made it
    billing: dict = field(default_factory=dict)  # its subscription as the control plane last pushed it
    hidden: bool | None = None  # a tenant's root, never shown or counted; none until its first sign-in decides

    def as_dict(self) -> dict:
        return {"org_id": self.org_id, "name": self.name or self.org_id, "description": self.description,
                "parent": self.parent, "logo_url": self.logo_url, "status": self.status, "managed": self.managed,
                "plan": self.plan, "owner": self.owner, "created_at": self.created_at, "origin": self.origin,
                "billing": self.billing, "hidden": self.hidden}


def lineage(orgs: dict[str, Org], org_id: str) -> list[str] | None:
    """The organization and its ancestors, nearest first; none when a parent is missing or the chain loops."""
    chain, current = [], org_id
    while current is not None:
        if current in chain or current not in orgs:
            return None
        chain.append(current)
        current = orgs[current].parent
    return chain


@dataclass(frozen=True)
class Principal:
    """Who is asking: the agent, and the user it acts for (if any)."""

    agent: str
    user: str | None = None
    groups: tuple[str, ...] = ()
    scopes: tuple[str, ...] = ()  # cx:* token scopes; none means no operation limit
    token: str | None = None  # the id of the token issued here that this request carries
    rate: int | None = None  # that token's own requests per minute; none uses the gateway's token limit
    role: str | None = None  # the gateway role the token carries: admin, developer or member
    org: str | None = None  # the organization the token names; none is the default one, or every one for a plain admin
    kind: str | None = None  # a person's token kind (session, personal, oauth); none for an agent or a service

    def sets(self) -> list[list[str]]:
        """Grant sets that must all match; with a user, access is agent ∩ user."""
        if self.user is None:
            return [[f"agent:{self.agent}", *self.groups, "*"]]
        return [[f"agent:{self.agent}", "*"], [f"user:{self.user}", *self.groups, "*"]]

    def can(self, grants: list[str]) -> bool:
        return all(set(s) & set(grants) for s in self.sets())


@dataclass
class SourceDocument:
    document_id: str
    title: str
    content: bytes
    content_type: str
    acl: dict
    metadata: dict
    content_hash: str


@dataclass
class Chunk:
    chunk_id: str
    document_id: str
    space_id: str
    text: str
    metadata: dict
    acl: dict = field(default_factory=lambda: {"read": ["*"]})
    seq: int = 0


# Plugin interfaces: swap any component without changing the API (stores: see BaseStore in contextgw.db.models).

class Connector(Protocol):
    name: str
    def list_changes(self) -> Iterator[SourceDocument]: ...


class Parser(Protocol):
    def parse(self, doc: SourceDocument) -> dict: ...


class Chunker(Protocol):
    def chunk(self, parsed: dict, doc: SourceDocument, space_id: str) -> Iterable[Chunk]: ...


class Embedder(Protocol):
    model_id: str
    dimensions: int
    def embed(self, texts: list[str]) -> list[list[float]]: ...


class Reranker(Protocol):
    def rerank(self, query: str, candidates: list[Chunk], top_k: int) -> list[tuple[Chunk, float]]: ...


class Guardrail(Protocol):
    name: str
    def apply(self, text: str) -> tuple[str, list[str]]: ...
