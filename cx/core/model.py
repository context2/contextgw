"""Core types: principals, documents, chunks, errors, and the plugin interfaces.

The plugin interfaces are the seams for swapping components (connectors, parsers,
chunkers, embedders, stores, rerankers, guardrails) without changing the API.
"""
from __future__ import annotations

from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field
from typing import Protocol
from uuid import uuid4

VERSION = "0.0.2"  # this product
SPEC_VERSION = "0.2.0"  # version of the standard it implements

STATUS = {"invalid_request": 400, "unauthenticated": 401, "forbidden": 403, "not_found": 404,
          "rate_limited": 429, "internal": 500, "unavailable": 503}


def request_id() -> str:
    return f"req_{uuid4().hex[:12]}"


class CXError(Exception):
    """An error with a stable code; serialised identically by REST and MCP."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code, self.message, self.status = code, message, STATUS[code]
        self.request_id = request_id()

    def body(self) -> dict:
        return {"error": {"code": self.code, "message": self.message, "request_id": self.request_id}}


@dataclass(frozen=True)
class Principal:
    """Who is asking: the agent, and the user it acts for (if any)."""

    agent: str
    user: str | None = None
    groups: tuple[str, ...] = ()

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


# Plugin interfaces: swap any component without changing the API (stores: see stores.base).

class Connector(Protocol):
    name: str
    def list_changes(self, since: str | None = None) -> Iterator[SourceDocument]: ...


class Parser(Protocol):
    content_types: list[str]
    def parse(self, doc: SourceDocument) -> dict: ...


class Chunker(Protocol):
    applies_to: list[str]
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
