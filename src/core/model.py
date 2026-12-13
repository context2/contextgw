# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Core types: principals, documents, chunks, errors, and the plugin interfaces that let components be swapped."""

from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field
from http import HTTPStatus
from typing import Protocol
from uuid import uuid4

VERSION = "0.7.0"  # this product
ISO = "%Y-%m-%dT%H:%M:%SZ"  # timestamp format of stored metadata, always UTC
ROOT = "root"  # the organization every space and token belongs to unless it names another

STATUS = {"invalid_request": 400, "unauthenticated": 401, "forbidden": 403, "not_found": 404,
          "rate_limited": 429, "internal": 500, "unavailable": 503}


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


@dataclass(frozen=True)
class Principal:
    """Who is asking: the agent, and the user it acts for (if any)."""

    agent: str
    user: str | None = None
    groups: tuple[str, ...] = ()
    scopes: tuple[str, ...] = ()  # cx:* token scopes; none means no operation limit
    org: str | None = None  # the organization the token names; an admin may pick one per request, else sees them all
    token: str | None = None  # the id of the token issued here that this request carries
    rate: int | None = None  # that token's own requests per minute; none uses the gateway's token limit
    role: str | None = None  # the gateway role the token carries: admin or user; none is neither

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
