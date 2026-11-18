# Context Interface Specification (CXI)

**Version:** 0.1.0 (draft)
**Status:** Proposal
**Author:** Thevindu
**Last updated:** November 2026

> *CXI is a working name.* This document defines a vendor-neutral contract for serving knowledge context to AI agents, in the same spirit as the Container Network Interface (CNI): the specification defines the contract, and any implementation or gateway can adopt it.

---

## 1. Purpose

Container runtimes do not care which network plugin is installed, because every plugin implements the same CNI contract. CXI applies the same idea to context retrieval:

- **Consumers** (agents, AI gateways, API gateways) call a fixed set of operations.
- **Context providers** (any implementation of a Context Gateway) implement those operations.
- **Plugins** inside a provider (connectors, parsers, chunkers, embedders, stores, guardrails) implement fixed internal interfaces, so they can be swapped.

Any AI gateway — WSO2 AI Gateway, Kong, Envoy AI Gateway / Agent Router, agentgateway, LiteLLM, or none — can front a CXI provider without custom integration code.

### 1.1 Design principles

1. **Protocol-neutral core.** Operations are defined once as JSON schemas, then bound to MCP and REST.
2. **Identity travels with the request.** Authorization decisions are always made by the provider, never only by the gateway in front.
3. **Pluggable everything.** No component is tied to a specific vendor, model, or database.
4. **Versioned and discoverable.** Consumers can ask a provider which spec version and capabilities it supports.
5. **Safe by default.** Retrieved content is treated as untrusted data.

### 1.2 Conventions

The key words **MUST**, **MUST NOT**, **SHOULD**, **SHOULD NOT**, and **MAY** are to be interpreted as described in RFC 2119.

---

## 2. Terminology

| Term | Definition |
|---|---|
| **Consumer** | Any client calling a CXI provider: an agent, an AI gateway, or an API gateway. |
| **Provider** | A service implementing this specification (a Context Gateway). |
| **Knowledge space** | An isolated, named collection of indexed knowledge. The unit of isolation. |
| **Document** | A single item from a source system (page, file, ticket, thread, record). |
| **Chunk** | A retrievable fragment of a document, with metadata. |
| **Principal** | The identity a request is evaluated against: an agent, a user, or both. |
| **Plugin** | A swappable internal component of a provider (see section 7). |

---

## 3. Architecture

```mermaid
flowchart LR
    A[Agent] --> G[Any gateway<br/>WSO2, Kong, Envoy, agentgateway, none]
    G -->|CXI over MCP or REST| P[CXI provider]
    subgraph P[CXI provider]
        direction TB
        API[CXI API layer] --> CORE[Retrieval core]
        CORE --> PL[Plugins:<br/>connector, parser, chunker,<br/>embedder, store, reranker, guardrail]
    end
```

There are two contracts:

- **North-bound (section 4–6):** consumer ↔ provider. This is what gateways and agents depend on.
- **South-bound (section 7):** provider ↔ plugins. This is what lets implementations swap components.

---

## 4. North-bound operations

Every provider **MUST** implement the core operations. Optional operations **MAY** be implemented and **MUST** be advertised through `capabilities`.

| Operation | Required | Purpose |
|---|---|---|
| `capabilities` | MUST | Return spec version, supported operations, and limits |
| `list_spaces` | MUST | List knowledge spaces the principal can read |
| `search` | MUST | Retrieve ranked chunks for a query within permitted scope |
| `fetch_document` | MUST | Return a document or section by ID |
| `get_related` | MAY | Return chunks related to a chunk or document |
| `ingest` | MAY | Push content into a space (for sources without a connector) |
| `delete_document` | MAY | Remove a pushed document |
| `health` | SHOULD | Liveness and readiness |

### 4.1 `capabilities`

**Response:**

```json
{
  "cxi_version": "0.1.0",
  "provider": { "name": "example-context-gateway", "version": "1.2.0" },
  "operations": ["capabilities", "list_spaces", "search", "fetch_document", "get_related"],
  "search": {
    "modes": ["hybrid", "vector", "keyword"],
    "max_top_k": 50,
    "supports_token_budget": true,
    "supports_filters": true
  },
  "bindings": ["mcp", "rest"]
}
```

### 4.2 `list_spaces`

**Response:**

```json
{
  "spaces": [
    {
      "space_id": "sre-runbooks",
      "name": "SRE runbooks",
      "description": "Operational runbooks and SOPs",
      "document_count": 1240,
      "last_synced": "2026-11-18T06:00:00Z"
    }
  ]
}
```

A provider **MUST** return only spaces the principal is authorised to read. It **MUST NOT** reveal the existence of other spaces.

### 4.3 `search`

**Request:**

```json
{
  "query": "how to rotate database credentials",
  "spaces": ["sre-runbooks", "shared"],
  "mode": "hybrid",
  "top_k": 10,
  "token_budget": 4000,
  "filters": {
    "source": ["confluence"],
    "updated_after": "2026-01-01T00:00:00Z"
  }
}
```

| Field | Required | Notes |
|---|---|---|
| `query` | Yes | Natural-language or keyword query |
| `spaces` | No | If omitted, all spaces the principal can read |
| `mode` | No | Default `hybrid` if supported |
| `top_k` | No | Provider default if omitted; capped at `max_top_k` |
| `token_budget` | No | If set, the provider **MUST** keep total returned content within it |
| `filters` | No | Metadata filters; unknown keys **MUST** be rejected with `invalid_request` |

**Response:**

```json
{
  "results": [
    {
      "chunk_id": "c_8f21",
      "document_id": "d_1029",
      "space_id": "sre-runbooks",
      "content": "To rotate credentials, first ...",
      "score": 0.87,
      "metadata": {
        "title": "Database credential rotation",
        "heading_path": ["Runbooks", "Databases", "Credential rotation"],
        "source": "confluence",
        "source_url": "https://wiki.example.com/x/abc",
        "last_updated": "2026-10-02T09:14:00Z"
      },
      "flags": []
    }
  ],
  "usage": { "tokens_returned": 2380 },
  "request_id": "req_5c1e"
}
```

Rules:

- Results **MUST** be filtered by authorisation **before** ranking and truncation, so unauthorised content never influences what is returned.
- Every result **MUST** include enough metadata to cite its source (`source_url` or `document_id`).
- `score` **SHOULD** be normalised to 0–1 but is only comparable within one response.
- `flags` **MAY** contain guardrail markers (see section 6), e.g. `"possible_prompt_injection"`, `"pii_redacted"`.

### 4.4 `fetch_document`

**Request:**

```json
{ "document_id": "d_1029", "section": "Credential rotation", "token_budget": 3000 }
```

**Response:** the document (or section) content plus the same `metadata` shape as `search` results. Authorisation rules are identical to `search`.

### 4.5 `get_related` (optional)

**Request:** `{ "chunk_id": "c_8f21", "top_k": 5 }` → same response shape as `search`.

### 4.6 `ingest` (optional)

**Request:**

```json
{
  "space_id": "team-notes",
  "document_id": "external-123",
  "title": "Incident review 2026-11-02",
  "content": "...",
  "content_type": "text/markdown",
  "acl": { "read": ["group:sre-team"] },
  "metadata": { "source": "push" }
}
```

The provider **MUST** apply the same parsing, chunking, embedding, and guardrail pipeline as connector-sourced content.

---

## 5. Protocol bindings

Operations are defined once (section 4) and bound to transports. A provider **MUST** implement at least one binding and **SHOULD** implement both.

### 5.1 MCP binding

- Transport: MCP **Streamable HTTP**.
- Each operation is exposed as an MCP tool with the same name and the JSON schemas above as its input and output schemas.
- Tool descriptions **SHOULD** be written for agents (what the tool is for, when to use it), since agents select tools by description.

| MCP tool | Operation |
|---|---|
| `cxi_capabilities` | `capabilities` |
| `cxi_list_spaces` | `list_spaces` |
| `cxi_search` | `search` |
| `cxi_fetch_document` | `fetch_document` |
| `cxi_get_related` | `get_related` |

The `cxi_` prefix avoids name collisions when a gateway aggregates many MCP servers.

### 5.2 REST binding

- Base path: `/cxi/v1`
- Content type: `application/json`
- An OpenAPI 3.1 document **MUST** be served at `/cxi/v1/openapi.json`.

| Method | Path | Operation |
|---|---|---|
| GET | `/cxi/v1/capabilities` | `capabilities` |
| GET | `/cxi/v1/spaces` | `list_spaces` |
| POST | `/cxi/v1/search` | `search` |
| GET | `/cxi/v1/documents/{document_id}` | `fetch_document` |
| GET | `/cxi/v1/chunks/{chunk_id}/related` | `get_related` |
| POST | `/cxi/v1/documents` | `ingest` |
| DELETE | `/cxi/v1/documents/{document_id}` | `delete_document` |
| GET | `/cxi/v1/health` | `health` |

### 5.3 Errors

Errors use one shape in both bindings:

```json
{ "error": { "code": "forbidden", "message": "Principal cannot read space 'finance'", "request_id": "req_5c1e" } }
```

| Code | HTTP status | Meaning |
|---|---|---|
| `invalid_request` | 400 | Malformed request or unknown filter |
| `unauthenticated` | 401 | Missing or invalid identity token |
| `forbidden` | 403 | Principal not authorised for the requested scope |
| `not_found` | 404 | Unknown document or chunk (also used to hide unauthorised items) |
| `rate_limited` | 429 | Too many requests |
| `unavailable` | 503 | Backend temporarily unavailable |
| `internal` | 500 | Unexpected error |

In the MCP binding, errors are returned as tool errors carrying the same JSON body.

---

## 6. Identity, authorisation, and safety

### 6.1 Identity contract

This is the part that makes CXI gateway-independent.

- Every request **MUST** carry a bearer token (`Authorization: Bearer <JWT>`), whether it comes directly from an agent or through a gateway.
- The provider **MUST** validate the token itself (signature, issuer, audience, expiry) against a configured identity provider (e.g. Asgardeo, Keycloak, Entra ID, Okta). It **MUST NOT** trust unsigned identity headers.
- Token claims used by CXI:

| Claim | Required | Meaning |
|---|---|---|
| `sub` | Yes | The calling agent or client |
| `aud` | Yes | **MUST** include the provider's audience |
| `act` / `on_behalf_of` | No | The end user, when the agent acts for a user (OAuth 2.0 token exchange, RFC 8693) |
| `groups` / `roles` | No | Used for ACL matching |

- When a user is present, the provider **MUST** apply the intersection of the agent's and the user's permissions.

### 6.2 Division of responsibility

| Concern | Gateway in front (any vendor) | CXI provider |
|---|---|---|
| Can this agent reach the provider at all? | ✔ | |
| Rate limiting, quotas | ✔ (coarse) | ✔ (per principal, optional) |
| Which spaces and documents can be read? | | ✔ **always** |
| Guardrails on retrieved content | optional | ✔ **always** |
| Audit of what was read | | ✔ **always** |

### 6.3 Safety requirements

- Providers **MUST** treat retrieved content as untrusted data.
- Providers **SHOULD** scan returned content for prompt-injection patterns and set the `possible_prompt_injection` flag rather than silently dropping content.
- Providers **SHOULD** redact secrets (API keys, tokens, private keys) and **MAY** redact PII, setting `pii_redacted` / `secret_redacted` flags.
- Providers **MUST** log `request_id`, principal, operation, spaces, and returned `document_id`s for audit.

---

## 7. South-bound plugin interfaces

Plugins let any implementation swap components without changing the north-bound contract. Interfaces are shown as Python protocols for clarity; other languages implement the equivalent.

```python
from typing import Protocol, Iterable, AsyncIterator
from dataclasses import dataclass

@dataclass
class SourceDocument:
    document_id: str
    title: str
    content: bytes
    content_type: str
    acl: dict            # e.g. {"read": ["group:sre-team"]}
    metadata: dict
    content_hash: str

@dataclass
class Chunk:
    chunk_id: str
    document_id: str
    space_id: str
    text: str
    metadata: dict
    acl: dict


class Connector(Protocol):
    """Pulls documents from a source system."""
    name: str
    async def list_changes(self, since: str | None) -> AsyncIterator[SourceDocument]: ...
    async def list_deletions(self, since: str | None) -> AsyncIterator[str]: ...


class Parser(Protocol):
    """Converts raw content to structured text."""
    content_types: list[str]
    def parse(self, doc: SourceDocument) -> dict: ...   # structured: sections, tables, code


class Chunker(Protocol):
    """Splits parsed content into chunks; one per source type."""
    applies_to: list[str]   # e.g. ["confluence", "markdown"]
    def chunk(self, parsed: dict, doc: SourceDocument, space_id: str) -> Iterable[Chunk]: ...


class Embedder(Protocol):
    model_id: str
    dimensions: int
    def embed(self, texts: list[str]) -> list[list[float]]: ...


class Store(Protocol):
    """Hybrid vector + keyword store with space isolation."""
    def upsert(self, chunks: list[Chunk], vectors: list[list[float]]) -> None: ...
    def delete_document(self, space_id: str, document_id: str) -> None: ...
    def search(self, query: str, vector: list[float], spaces: list[str],
               principals: list[str], filters: dict, top_k: int) -> list[tuple[Chunk, float]]: ...


class Reranker(Protocol):
    def rerank(self, query: str, candidates: list[Chunk], top_k: int) -> list[tuple[Chunk, float]]: ...


class Guardrail(Protocol):
    """Inspects or transforms content; returns (content, flags)."""
    name: str
    def apply(self, text: str) -> tuple[str, list[str]]: ...
```

### 7.1 Plugin registration

Plugins are declared in provider configuration, similar to a CNI config list:

```yaml
cxi_version: "0.1.0"
spaces:
  - space_id: sre-runbooks
    connectors:
      - type: confluence
        config: { base_url: "https://wiki.example.com", space_keys: ["SRE"] }
    chunker: heading-sections
pipeline:
  parser: docling
  embedder: { type: sentence-transformers, model: "<model-id>" }
  store: { type: pgvector, dsn: "env:PG_DSN" }
  reranker: { type: cross-encoder, model: "<model-id>" }
  guardrails:
    - prompt-injection-scan
    - secrets-redaction
    - presidio-pii
identity:
  issuer: "https://idp.example.com"
  audience: "cxi-provider"
```

Store plugins **MUST** enforce space isolation and ACL filtering inside `search`, not leave it to the caller.

---

## 8. Gateway adaptation guide

Because CXI uses standard MCP and REST, adopting it in a gateway is configuration, not code.

| Gateway | How to front a CXI provider |
|---|---|
| **WSO2 AI Gateway** | Register the provider's MCP endpoint as an MCP Proxy (or the REST API as an API). Apply gateway-level policies as needed; forward the caller's JWT. |
| **Kong Gateway / AI Gateway** | Proxy the REST binding as a standard service and route (works on open-source Kong). Use MCP features where the edition supports them. Forward the `Authorization` header. |
| **Envoy AI Gateway / Agent Router** | Register the MCP endpoint as an MCP backend; use its per-identity tool controls for coarse access. |
| **agentgateway** | Add the MCP endpoint as an MCP target; agentgateway aggregates `cxi_*` tools with other MCP servers. |
| **LiteLLM** | Register as an MCP server, or call the REST binding from agents directly. |
| **No gateway** | Agents connect to the MCP or REST endpoint directly with their own token. |

In every case the gateway **MUST** forward (or exchange) a valid token so the provider can perform its own authorisation (section 6.1).

---

## 9. Versioning and compatibility

- CXI uses semantic versioning. The version is reported in `capabilities.cxi_version` and the REST path (`/cxi/v1`).
- Minor versions **MUST** be backward compatible: new optional fields and operations only.
- Consumers **MUST** ignore unknown response fields.
- Breaking changes require a new major version and a new REST path (`/cxi/v2`).

---

## 10. Conformance

| Level | Requirements |
|---|---|
| **CXI Core** | `capabilities`, `list_spaces`, `search`, `fetch_document`; one binding; identity validation; authorisation before ranking; citations; audit logging |
| **CXI Standard** | Core + both bindings, `token_budget`, filters, hybrid search, guardrail flags |
| **CXI Extended** | Standard + `get_related`, `ingest`, `delete_document`, delegated user identity (token exchange) |

A conformance test suite **SHOULD** be published alongside the reference implementation, covering:

- Schema validation of every operation.
- Isolation tests: a principal must never receive chunks from a space or document it cannot read.
- Token-budget enforcement.
- Error-code behaviour.
- Prompt-injection flagging on seeded malicious documents.

---

## 11. Reference implementation (planned)

- Language: Python (FastAPI for REST, MCP Python SDK for MCP).
- Default plugins: Docling parser, per-source chunkers, pgvector + Postgres full-text store, cross-encoder reranker, secrets and prompt-injection guardrails.
- Separate worker processes for ingestion; stateless API layer for serving.

---

## 12. Open questions

- Final name for the specification.
- Should `search` support streaming partial results?
- Standard metadata filter vocabulary beyond `source` and `updated_after`.
- Should providers expose usage/cost metadata for gateways to aggregate?
- Governance: where the spec lives and how changes are proposed.
