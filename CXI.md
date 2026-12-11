# Context Interface Specification (CXI)

> CXI is a vendor-neutral contract for serving knowledge context to AI agents, in the spirit of the Container Network Interface (CNI). The specification defines the contract, and any provider or gateway can adopt it. Context Gateway is a provider that implements CXI.

| | |
|---|---|
| **Version** | 0.4.0 |
| **Machine-readable** | [`spec/cxi.openapi.yaml`](spec/cxi.openapi.yaml): OpenAPI 3.1, with JSON Schema 2020-12 for every message |
| **Conformance kit** | `cx conformance <url>` checks any provider (section 11) |
| **License** | Apache License 2.0, for the text and the schemas (section 14) |

---

## 1. Purpose

Container runtimes do not care which network plugin is installed, because every plugin implements the same CNI contract. CXI applies the same idea to context retrieval:

- **Consumers** (agents, AI gateways, API gateways) call a fixed set of operations.
- **Providers** (context gateways) implement those operations.
- **Plugins** inside a provider (connectors, parsers, chunkers, embedders, stores, guardrails) implement internal interfaces, so they can be swapped.

Any AI gateway can front a CXI provider without custom integration code. Examples are WSO2 AI Gateway, Kong, Envoy AI Gateway, agentgateway, LiteLLM, or no gateway at all.

### 1.1 Design principles

1. **Protocol-neutral core.** Operations are defined once as JSON schemas, then bound to MCP, REST and other transports.
2. **Identity travels with the request.** The provider always makes authorization decisions. It never relies only on the gateway in front.
3. **Pluggable everything.** No component is tied to a specific vendor, model or database.
4. **Versioned and discoverable.** The specification is versioned. Consumers can ask a provider which operations, bindings and limits it supports.
5. **Safe by default.** Retrieved content is treated as untrusted data.
6. **No branded names on the wire.** The specification fixes operation names and shapes. Providers choose their own base paths and URI schemes and advertise them.

### 1.2 Conventions

The key words **MUST**, **MUST NOT**, **REQUIRED**, **SHALL**, **SHALL NOT**, **SHOULD**, **SHOULD NOT**, **RECOMMENDED**, **NOT RECOMMENDED**, **MAY** and **OPTIONAL** are to be interpreted as described in BCP 14 [RFC 2119] [RFC 8174] when, and only when, they appear in all capitals, as shown here.

- Messages are JSON [RFC 8259], encoded as UTF-8. Timestamps are RFC 3339 date-times. URIs follow RFC 3986.
- Message shapes are defined normatively by the JSON Schemas in `spec/cxi.openapi.yaml`. The examples in this document are informative. Where the two disagree, this document is corrected to match the schemas.
- Consumers **MUST** ignore unknown members, and providers **MUST NOT** rely on consumers understanding them.

---

## 2. Terminology

| Term | Definition |
|---|---|
| **Consumer** | Any client calling a CXI provider: an agent, an AI gateway, or an API gateway. |
| **Provider** | A service implementing this specification (a context gateway). |
| **Knowledge space** | An isolated, named collection of indexed knowledge. The unit of isolation. |
| **Document** | A single item from a source system (page, file, ticket, thread, record, table). |
| **Chunk** | A retrievable fragment of a document, with metadata. |
| **Principal** | The identity a request is evaluated against: an agent, a user, or both. |
| **Grant** | A principal string in an access list: `agent:<sub>`, `user:<sub>`, `group:<name>`, or `*`. |
| **Plugin** | A swappable internal component of a provider (see section 8). |
| **Memory** | A short fact an agent keeps about the user it acts for, owned by exactly that agent and user (see 4.11). |

---

## 3. Architecture

```mermaid
flowchart LR
    A[Agent] --> G[Any gateway<br/>WSO2, Kong, Envoy, agentgateway, none]
    G -->|CXI over MCP, REST or A2A| P
    subgraph P[CXI provider]
        direction TB
        API[Bindings] --> CORE[Retrieval core]
        CORE --> PL[Plugins:<br/>connector, parser, chunker,<br/>embedder, store, reranker, guardrail]
    end
```

There are two contracts:

- **North-bound (sections 4 to 7):** consumer ↔ provider. Gateways and agents depend on this.
- **South-bound (section 8):** provider ↔ plugins. Implementations swap components through this.

---

## 4. North-bound operations

Every provider **MUST** implement the core operations. Optional operations **MAY** be implemented and **MUST** then be listed in `capabilities.operations`.

| Operation | Required | Purpose |
|---|---|---|
| `capabilities` | MUST | Spec version, operations, bindings, base path and limits |
| `list_spaces` | MUST | Knowledge spaces the principal can read |
| `search` | MUST | Ranked chunks for a query, within the permitted scope |
| `fetch_document` | MUST | A document, or one section of it, by ID |
| `get_related` | MAY | Chunks related to a chunk |
| `graph` | MAY | The principal's map of spaces, documents, sections, entities and links |
| `augment` | MAY | Add cited context to a chat-completions request |
| `list_tables` | MAY | Structured tables the principal can query |
| `query_table` | MAY | One read-only query over permitted tables |
| `ask_table` | MAY | Natural-language question answered over permitted tables |
| `ingest` | MAY | Push content into a space |
| `delete_document` | MAY | Remove a pushed document |
| `health` | SHOULD | Liveness, readiness and component states |
| `remember` | MAY | Keep facts and preferences the user states, as the caller's memories |
| `recall` | MAY | The caller's memories, most relevant first |
| `forget` | MAY | Delete one or all of the caller's memories |
| `usage` | MAY | The caller's own request count and token quota |

### 4.1 `capabilities`

```json
{
  "provider": { "name": "example-provider", "version": "1.2.0" },
  "operations": ["capabilities", "list_spaces", "search", "fetch_document", "get_related"],
  "search": {
    "modes": ["keyword", "vector", "hybrid"],
    "max_top_k": 50,
    "supports_token_budget": true,
    "supports_filters": true,
    "filters": ["source", "updated_after"]
  },
  "bindings": ["mcp", "rest"],
  "rest_base": "/example/v1",
  "endpoints": { "rest": "/example/v1", "mcp": "/mcp", "discovery": "/.well-known/context-provider",
                 "resource_metadata": "/.well-known/oauth-protected-resource" }
}
```

- `spec_version` is **OPTIONAL**. A provider **MAY** report the version of this specification it follows. Consumers learn what a provider supports from `operations`, `search` and `bindings`, not from a version.
- `search.modes` **MUST** list only the modes actually available.
- `rest_base` **MUST** be present when the REST binding is offered.
- `endpoints` **SHOULD** give the path of each binding and discovery document, relative to the provider's origin.

### 4.2 `list_spaces`

```json
{
  "spaces": [
    { "space_id": "engineering", "name": "Engineering", "description": "Service guides and runbooks",
      "document_count": 1240, "last_synced": "2026-11-18T06:00:00Z" }
  ]
}
```

- A provider **MUST** return only the spaces the principal is authorised to read, and **MUST NOT** reveal that other spaces exist.
- `document_count` **MUST** count only documents the principal may read.

### 4.3 `search`

**Request:**

```json
{
  "query": "how to rotate database credentials",
  "spaces": ["engineering", "company"],
  "mode": "hybrid",
  "top_k": 10,
  "token_budget": 4000,
  "filters": { "source": ["confluence"], "updated_after": "2026-01-01T00:00:00Z" },
  "expand": 1,
  "max_per_document": 2
}
```

| Field | Required | Notes |
|---|---|---|
| `query` | Yes | Natural-language or keyword query |
| `spaces` | No | If omitted, all spaces the principal can read |
| `mode` | No | One of `capabilities.search.modes`; the provider default if omitted |
| `top_k` | No | Capped at `max_top_k` |
| `token_budget` | No | If set, the total content returned **MUST** fit within it |
| `filters` | No | Unknown keys **MUST** be rejected with `invalid_request` |
| `expand` | No | Include up to this many neighbouring chunks around each hit |
| `max_per_document` | No | Cap on results from any one document |

**Response:**

```json
{
  "results": [
    {
      "chunk_id": "c_8f21",
      "document_id": "d_1029",
      "space_id": "engineering",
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

- **Isolation before ranking.** Results **MUST** be filtered by authorisation before ranking and truncation. Unauthorised content **MUST NOT** influence results, their order, or their scores. This includes corpus statistics such as document frequencies.
- Unknown spaces and forbidden spaces **MUST** produce the same error, so that existence is not revealed.
- Every result **MUST** carry enough metadata to cite its source (`source_url` or `document_id`).
- `score` **SHOULD** be normalised to the range 0 to 1, and is only comparable within one response.
- `flags` reports guardrail and assembly markers (section 7.3). `truncated` means the content was cut to fit `token_budget`.
- A provider **SHOULD** bound the size of queries and chat messages, and **MUST** answer an oversized request with `invalid_request`. `cx` accepts 8,000 characters per query, and 2,000 messages or 2,000,000 characters per chat request.

### 4.4 `fetch_document`

**Request:** `{ "document_id": "d_1029", "section": "Credential rotation", "token_budget": 3000 }`

**Response:** the document (or section) content, with the same `metadata` and `flags` shape as `search`. Authorisation rules are the same as for `search`. An unreadable document **MUST** return `not_found`.

### 4.5 `get_related` (optional)

**Request:** `{ "chunk_id": "c_8f21", "top_k": 5 }`. The response has the same shape as `search`. Graph neighbours (linked documents, shared entities) **MAY** be included and **MUST** be readable by the principal.

### 4.6 `graph` (optional)

```json
{
  "spaces": [{ "space_id": "engineering", "name": "Engineering",
               "documents": [{ "document_id": "d_1", "title": "...", "source_url": "...",
                               "sections": [{ "chunk_id": "c_1", "heading_path": ["..."], "tokens": 120 }] }] }],
  "entities": [{ "entity": "service:payments", "documents": ["d_1", "d_2"] }],
  "links": [{ "from": "d_1", "to": "d_2" }]
}
```

Only readable documents may appear. Links to unreadable documents **MUST** be omitted.

### 4.7 `augment` (optional)

The request is any chat-completions request, plus an optional `retrieval` object with `spaces`, `mode`, `top_k`, `token_budget`, `expand`, `max_per_document`, `diversity`, `spotlight`, `memory` and `remember` (see 4.11). The provider returns the same request with one added message containing cited context. All other fields **MUST** pass through unchanged. The context **MUST** be:

- filtered to what the principal may read
- cited as `[n]`
- fenced as reference data rather than instructions
- marked where prompt injection is suspected

Providers **SHOULD** resolve follow-up questions from earlier user turns.

`retrieval.spotlight` is `none` (default), `delimit` or `datamark`. It marks the retrieved text with a marker that is random for each request, so a document cannot forge it. A provider **MAY** leave out of the prompt content flagged `possible_prompt_injection` from sources it does not trust.

### 4.8 Structured tables (optional)

- `list_tables` returns `{ "tables": [{ "table", "space_id", "document_id", "columns": [{ "name", "example" }] }] }`.
- `query_table` takes `{ "sql": "SELECT ...", "max_rows": 200 }` and returns `{ "columns", "rows", "truncated", "sources" }`.
- `ask_table` takes `{ "question": "..." }` and returns the generated `sql` together with the same result shape.

Queries **MUST** be read-only, bounded in time and rows, and limited to tables backed by documents the principal may read.

### 4.9 `ingest` and `delete_document` (optional)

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

Pushed content **MUST** pass through the same parsing, chunking, embedding and guardrail pipeline as connector content. Writing **MUST** require write access to the space.

### 4.10 `health`

```json
{ "status": "ok", "version": "1.2.0", "components": { "store": "postgres", "events": "connected" } }
```

`components` reports the state of each optional dependency, so orchestrators can wait for readiness.

### 4.11 Memory (optional)

Memory lets an agent keep what a user tells it across conversations: preferences, facts about the user, how they work.

- `remember` takes `{ "messages": [chat messages] }` or `{ "messages": "one statement" }`. The provider derives memories from the user's turns. It **MAY** add memories, update or delete existing ones, or change nothing, and returns `{ "memories": [{ "op": "add" | "update" | "delete", "memory_id", "content" }] }`. A provider **MAY** refuse to store a memory that a guardrail flags, and then reports how many it refused as `rejected`.
- `recall` takes `{ "query", "top_k", "token_budget" }`, all optional, and returns results in the `search` shape, with the memory ID as `chunk_id`. Without `query`, it lists memories, newest first.
- `forget` takes `{ "memory_id" }` and returns `{ "forgotten": [ids] }`. Without `memory_id`, it removes every memory of the caller.

Rules:

- A memory **MUST** belong to the exact principal that wrote it: the same agent, acting for the same user or for no user. No other principal may recall, change or forget it. That includes another user of the same agent, another agent acting for the same user, and the agent acting on its own.
- The owner **MUST** come from the validated identity, never from the request.
- A memory ID owned by someone else **MUST** be answered with `not_found`.
- Memories **MUST NOT** appear in `list_spaces`, `search`, `fetch_document`, `graph` or any other knowledge operation.
- Recalled memories are untrusted content (section 7): guardrails and flags apply.
- `augment` **SHOULD** add the caller's relevant memories in their own fenced block, unless `retrieval.memory` is `false`. When `retrieval.remember` is `true`, it **MAY** remember the latest user message.

### 4.12 `usage` (optional)

```json
{ "agent": "dev-assistant", "requests_today": 42, "tokens_per_day": 100000, "tokens_remaining": 87500,
  "resets_at": 1796428800 }
```

It reports the caller's own consumption only. `requests_today` counts requests in the current one-day window, and is `null` when the counter store cannot be reached. `tokens_per_day` is `null` when there is no quota; `tokens_remaining` and `resets_at` (Unix seconds) are then absent. The call **MUST NOT** be refused because the quota is used up.

---

## 5. Bindings

Operations are defined once (section 4) and then bound to transports. A provider **MUST** implement at least one binding and **SHOULD** implement both MCP and REST.

### 5.0 Discovery

A provider **SHOULD** serve a discovery document at the well-known URI `/.well-known/context-provider` [RFC 8615] on its origin. It is public, and it names everything a consumer needs to find the rest:

```json
{ "provider": { "name": "example-provider", "version": "1.2.0" }, "rest_base": "/example/v1", "bindings": ["mcp", "rest"],
  "endpoints": { "mcp": "/mcp", "openapi": "/example/v1/openapi.json",
                 "resource_metadata": "/.well-known/oauth-protected-resource" } }
```

### 5.1 MCP

- Transport: MCP **Streamable HTTP**. Stateless mode is **RECOMMENDED** so that serving survives restarts, scaling and suspended agents.
- Each operation is a tool **named after the operation** (`search`, `fetch_document`, …), with the schemas above as its input and output schemas.
- Read-only tools **SHOULD** be annotated `readOnlyHint`.
- A gateway that aggregates several MCP servers namespaces tool names itself, for example with the target name as a prefix. Providers **MUST NOT** add a branded prefix.
- Documents **MAY** be exposed as resources under a provider-chosen scheme, `<scheme>://{space_id}/{document_id}`, with the same authorisation as `fetch_document`.
- Providers **MAY** offer prompts. A `cited_answer` prompt that pre-fills cited context is **RECOMMENDED**.
- Tool descriptions **SHOULD** be written for agents: what the tool is for and when to use it.
- **Authorization** follows the MCP authorization specification. A request without a valid token **MUST** get HTTP 401 with a `WWW-Authenticate: Bearer` challenge [RFC 6750] carrying a `resource_metadata` URL, and the provider **MUST** serve OAuth 2.0 Protected Resource Metadata [RFC 9728] there, naming its authorization servers.

### 5.2 REST

- **Base path:** provider-chosen, versioned (for example `/example/v1`), and advertised as `capabilities.rest_base`. The paths below are relative to it.
- **Content type:** `application/json`; errors are `application/problem+json` (section 5.4).
- **OpenAPI:** an OpenAPI 3.1 document **MUST** be served at `{rest_base}/openapi.json`. The CXI operations in it **MUST** be compatible with `spec/cxi.openapi.yaml`.
- **Rate limits:** a `rate_limited` response **SHOULD** carry `Retry-After` [RFC 9110] with the seconds until the caller may retry.
- **Tracing:** providers **SHOULD** accept W3C Trace Context (`traceparent`, `tracestate`) and continue the caller's trace.

| Method | Path | Operation |
|---|---|---|
| GET | `/capabilities` | `capabilities` |
| GET | `/spaces` | `list_spaces` |
| POST | `/search` | `search` |
| GET | `/documents/{document_id}` | `fetch_document` |
| GET | `/chunks/{chunk_id}/related` | `get_related` |
| GET | `/graph` | `graph` |
| POST | `/augment` | `augment` |
| GET | `/tables` | `list_tables` |
| POST | `/tables/query` | `query_table` |
| POST | `/tables/ask` | `ask_table` |
| POST | `/documents` | `ingest` |
| DELETE | `/documents/{document_id}` | `delete_document` |
| GET | `/health` | `health` |
| GET | `/usage` | `usage` |
| POST | `/memories` | `remember` |
| GET | `/memories` | `recall` (query parameters) |
| DELETE | `/memories` | `forget` (`?memory_id=`) |

### 5.3 Other bindings (optional)

- **A2A:** an agent card at `/.well-known/agent-card.json` and JSON-RPC 2.0 `message/send`. Each answer contains cited text plus the results as data. Malformed requests get JSON-RPC errors (`-32700` parse error, `-32600` invalid request, `-32601` method not found), and notifications get no reply.
- **Events:** event bindings (for example NATS) **SHOULD** use CloudEvents 1.0: audit records as events of a provider-named type (for example `example.audit`), and pushed changes accepted as plain JSON or as structured or binary CloudEvents.
- **Webhooks:** a provider that accepts webhooks from source systems **SHOULD** verify Standard Webhooks signatures (`webhook-id`, `webhook-timestamp`, `webhook-signature`), and **MAY** also accept a source's own scheme, such as GitHub's `X-Hub-Signature-256`.
- **Chat-completions passthrough:** an OpenAI-compatible `/v1/chat/completions` that applies `augment` and then forwards the request to a configured model. Gateways can then point an LLM route at the provider using configuration only. A provider **SHOULD** run its guardrails on the model's reply, including tool call arguments, and **SHOULD** count the model's tokens against the caller's quota. Checking a streamed reply can mean holding it until it is complete. Flags raised on a reply are returned in a response header (`cx` uses `X-CX-Flags`).

### 5.4 Errors

All bindings use one error shape: problem details [RFC 9457], with the CXI error `code` and the `request_id` as extension members. Over HTTP the media type is `application/problem+json`.

```json
{ "type": "about:blank", "title": "Forbidden", "status": 403,
  "detail": "space 'finance' is not accessible", "code": "forbidden", "request_id": "req_5c1e",
  "error": { "code": "forbidden", "message": "space 'finance' is not accessible", "request_id": "req_5c1e" } }
```

- `type` is `about:blank` (the title is then the HTTP status phrase), unless a provider documents its own problem types. Consumers **SHOULD** branch on `code`, which is the same in every binding.
- `error` repeats the CXI 0.3 shape for older consumers. It is deprecated, and 1.0 removes it.

| Code | HTTP status | Meaning |
|---|---|---|
| `invalid_request` | 400 | Malformed request or unknown filter |
| `unauthenticated` | 401 | Missing or invalid identity token |
| `forbidden` | 403 | Principal not authorised for the requested scope |
| `not_found` | 404 | Unknown document or chunk (also used to hide unauthorised items) |
| `rate_limited` | 429 | Too many requests |
| `internal` | 500 | Unexpected error |
| `unavailable` | 503 | A backend or required dependency is unavailable |

- **MCP:** errors come back as tool errors carrying the same JSON body, except authentication, which fails at the HTTP layer (section 5.1).
- **HTTP 401** responses **MUST** carry a `WWW-Authenticate: Bearer` challenge [RFC 6750] with `resource_metadata` [RFC 9728], and `error="invalid_token"` when a token was sent.
- **REST:** responses **SHOULD** carry the request ID in an `X-Request-Id` header.

---

## 6. Identity and authorisation

### 6.1 Identity contract

This is the part that makes CXI gateway-independent.

- Every request **MUST** carry a bearer token (`Authorization: Bearer <JWT>`), whether it comes from an agent directly or through a gateway. Agent cards and `health` **MAY** be public.
- The provider **MUST** validate the token itself (signature, issuer, audience, expiry) against a configured identity provider. It **MUST NOT** trust unsigned identity headers.
- Tokens are JWTs [RFC 7519] signed with an asymmetric algorithm. Keys come from a JWK Set [RFC 7517], configured directly or found through OpenID Connect Discovery or OAuth 2.0 Authorization Server Metadata [RFC 8414]. Discovery metadata **MUST** name the configured issuer exactly.
- The token's audience **MUST** identify the provider. With resource indicators [RFC 8707], as MCP clients use them, that is the provider's resource URL from its protected resource metadata.

| Claim | Required | Meaning |
|---|---|---|
| `sub` | Yes | The calling agent or client |
| `aud` | Yes | **MUST** include the provider's audience |
| `act.sub` / `on_behalf_of` | No | The end user, when the agent acts for a user (RFC 8693 token exchange) |
| `groups` / `roles` | No | Used for grant matching |

- When a user is present, the provider **MUST** apply the intersection of the agent's and the user's permissions.

A provider **MAY** limit operations by token scope (`scope` [RFC 9068]). A scope narrows what a caller may do and **MUST NOT** widen it. The reference provider reads `cx:search`, `cx:read`, `cx:write`, `cx:spaces`, `cx:admin` and `cx:*`; a token with none of them is not limited.

### 6.2 Authorisation layers

1. **Space policy:** who may read and write each space. This may be static grants or an external policy engine. An external engine that cannot be reached **MUST** fail closed.
2. **Document ACLs:** captured from the source system or supplied at ingest, and enforced inside the store query.

Revoked access **MUST** take effect no later than the next sync.

### 6.3 Division of responsibility

| Concern | Gateway in front | CXI provider |
|---|---|---|
| Can this agent reach the provider at all? | ✔ | |
| Rate limiting and quotas | ✔ (coarse) | ✔ (per principal, optional) |
| Which spaces and documents can be read? | | ✔ **always** |
| Guardrails on retrieved content | optional | ✔ **always** |
| Audit of what was read | | ✔ **always** |

---

## 7. Safety and audit

### 7.1 Untrusted content

Providers **MUST** treat retrieved content as untrusted data, and **SHOULD** fence it as reference material wherever it is placed into model input.

### 7.2 Guardrails

- Providers **SHOULD** scan returned content for prompt-injection patterns and flag it rather than silently dropping it.
- Providers **SHOULD** redact secrets, and **MAY** redact PII.
- Detectors can be evaded, so consumers **MUST NOT** treat a flag, or its absence, as a security boundary.
- Providers **SHOULD** refuse outbound calls to cloud metadata and link-local addresses from connectors and plugins.
- Providers **MAY** keep flagged content out of the index, and **MAY** guard sources they trust less more strictly.

### 7.3 Flags

| Flag | Meaning |
|---|---|
| `possible_prompt_injection` | Content resembles an instruction to the model |
| `secret_redacted` | Credentials were removed |
| `pii_redacted` | Personal data was removed |
| `hidden_text_removed` | Zero-width, Unicode tag or bidi control characters were removed |
| `markup_removed` | HTML comments, scripts, styles or hidden elements were removed |
| `link_neutralized` | An external image, script URL or payload-carrying link was removed |
| `term_redacted` | A configured denylist term or pattern was removed |
| `truncated` | Content was cut to fit `token_budget` |
| `unsafe_content` | A safety classifier judged the text harmful |
| `safety_unchecked` | The safety classifier did not answer, and the provider is set to continue |
| `guardrail_unchecked` | A remote guardrail did not answer, and the provider is set to continue |
| `ungrounded_claim` | A model reply makes a claim the retrieved context does not support |
| `grounding_unchecked` | Grounding of a model reply could not be judged |

Consumers **MUST** accept flags they do not know.

### 7.4 Audit

Providers **MUST** log `request_id`, principal (agent and user), operation, spaces and returned `document_id`s for every request, including denied ones. They **SHOULD** record each policy decision and the guardrail flags raised, and **MUST NOT** log content, queries or tokens. A provider **MAY** chain records (each carrying a digest of the one before) so that edits are detectable. Providers **MUST NOT** return text derived only for indexing, such as chunk context, in result or document metadata. Streamed audit records **SHOULD** be CloudEvents (section 5.3).

---

## 8. South-bound plugin interfaces

Plugins let any implementation swap components without changing the north-bound contract. Interfaces are shown as Python protocols for clarity; other languages implement the equivalent.

```python
class Connector(Protocol):
    name: str
    def list_changes(self) -> Iterator[SourceDocument]: ...

class Parser(Protocol):
    def parse(self, doc: SourceDocument) -> dict: ...        # {"title", "sections": [{"heading_path", "text"}]}

class Chunker(Protocol):
    def chunk(self, parsed: dict, doc: SourceDocument, space_id: str) -> Iterable[Chunk]: ...

class Embedder(Protocol):
    model_id: str
    dimensions: int
    def embed(self, texts: list[str]) -> list[list[float]]: ...

class Store(Protocol):
    """Every principal set must be granted; isolation is enforced inside the store."""
    def upsert(self, chunks: list[Chunk], vectors: list[list[float]] | None) -> None: ...
    def delete_document(self, space_id: str, document_id: str) -> int: ...
    def search(self, query: str, vector: list[float] | None, spaces: list[str],
               principals: list[list[str]], filters: dict, top_k: int) -> list[tuple[Chunk, float]]: ...

class Reranker(Protocol):
    def rerank(self, query: str, candidates: list[Chunk], top_k: int) -> list[tuple[Chunk, float]]: ...

class Guardrail(Protocol):
    name: str
    def apply(self, text: str) -> tuple[str, list[str]]: ...  # (content, flags)
```

Store plugins **MUST** enforce space isolation and ACL filtering inside `search`, not leave it to the caller. Plugins **SHOULD** be selectable by configuration, by built-in name or by an importable path.

---

## 9. Gateway adaptation guide

CXI uses standard MCP and REST, so adopting it in a gateway is configuration, not code.

| Gateway | How to front a CXI provider |
|---|---|
| **WSO2 AI Gateway** | Register the MCP endpoint as an MCP proxy, or import `{rest_base}/openapi.json` as a REST API, and forward the caller's JWT. |
| **Kong** | Route `{rest_base}` and the MCP endpoint to the provider. The `Authorization` header is forwarded by default. |
| **Envoy AI Gateway** | Register the MCP endpoint as an MCP backend. |
| **agentgateway** | Add the MCP endpoint as an MCP target with JWT passthrough. |
| **LiteLLM** | Register the MCP server, or point a model route at the chat-completions passthrough. |
| **No gateway** | Agents connect directly with their own token. |

In every case, the gateway **MUST** forward (or exchange) a valid token so that the provider can perform its own authorisation.

---

## 10. Versioning and compatibility

- CXI uses Semantic Versioning 2.0.0. This document and `spec/cxi.openapi.yaml` carry the version. Providers **MAY** report it as `spec_version`, and **MAY** put a major version in their REST base path.
- Before 1.0, a minor version **MAY** contain breaking changes, and they are listed in section 13. From 1.0 on, minor versions **MUST** be backward compatible.
- Consumers **MUST** ignore unknown response fields.

---

## 11. Conformance

| Level | Requirements |
|---|---|
| **Core** | `capabilities`, `list_spaces`, `search`, `fetch_document`; one binding; identity validation; isolation before ranking; citations; audit |
| **Standard** | Core, plus MCP and REST, `token_budget`, filters, hybrid search, guardrail flags |
| **Extended** | Standard, plus `get_related`, `ingest`, `delete_document`, delegated identity |
| **Context** | Extended, plus `graph`, `augment` and structured tables |
| **Memory** | Context, plus `remember`, `recall` and `forget` |

The reference conformance kit checks any provider over HTTP. It works through discovery and validates every response against the spec's schemas:

```bash
pip install "contextgw[conformance]"
cx conformance https://provider.example --token "$TOKEN" --restricted-token "$NARROWER_TOKEN"
```

It covers:
- discovery and `capabilities`
- schema validation of every read operation
- error codes, problem details, and existence hiding (unknown and unreadable are indistinguishable)
- bearer challenges and RFC 9728 metadata, over REST and MCP
- token-budget enforcement
- isolation: with a second, narrower token, the kit checks that it sees a subset of spaces and never receives their content

It reports the highest level met. Isolation through ranking, and prompt-injection flags, need seeded data, so implementations **SHOULD** test them in their own suites, as `cx` does on every storage backend.

---

## 12. Open questions

- Should `search` support streaming partial results?
- A standard metadata filter vocabulary beyond `source` and `updated_after`.
- Usage and cost metadata for gateways to aggregate.
- Registering `context-provider` as a well-known URI suffix with IANA [RFC 8615]. Until then it is provisional.

---

## 13. Changes

### Additions to 0.4.0

All additions are optional for consumers. Providers that bound input sizes now reject requests they accepted before.

| Addition | Where | Why |
|---|---|---|
| `usage` operation and `GET /usage` | 4.12, 5.2 | A caller can see its request count and quota |
| `retrieval.spotlight` on `augment` | 4.7 | Retrieved text is marked with a marker documents cannot forge |
| `rejected` on `remember` | 4.11 | Flagged memories can be refused |
| Input size limits | 4.3 | Unbounded input costs the provider and evades detectors |
| Guardrails and quota on chat passthrough replies | 5.3 | Model output can leak secrets and exfiltration links |
| Five flags, outbound call, trust and audit rules | 7 | New guardrail layers |

### 0.3.0 to 0.4.0

Open standards on the wire. All changes are additive for consumers: the CXI 0.3 `error` object is still present.

| 0.3.0 | 0.4.0 | Why |
|---|---|---|
| `{"error": {...}}` | RFC 9457 problem details, keeping `error` | A standard error format any HTTP client understands |
| Tool error for a missing token over MCP | HTTP 401, `WWW-Authenticate`, RFC 9728 metadata | Required by the MCP authorization specification |
| — | `/.well-known/context-provider` and `capabilities.endpoints` | Consumers find every binding from the origin alone |
| `spec_version` required | `spec_version` optional | Capabilities, not version numbers, say what a provider supports |
| — | `Retry-After`, W3C Trace Context, CloudEvents, Standard Webhooks, JSON-RPC 2.0 errors | One standard per concern instead of local conventions |
| — | OpenID Connect Discovery and RFC 8414 for keys; RFC 8707 audiences | Point a provider at an issuer and nothing else |
| — | `spec/cxi.openapi.yaml`, the conformance kit, BCP 14, references, license and governance | A specification others can implement and test against |

### 0.2.0 to 0.3.0

All changes are additive: a 0.2.0 consumer works unchanged.

| 0.2.0 | 0.3.0 | Why |
|---|---|---|
| — | `remember`, `recall` and `forget` (section 4.11) | Agents keep what users tell them, isolated per agent and user |
| — | `retrieval.memory` and `retrieval.remember` on `augment` | Memory reaches LLM traffic with configuration only |
| — | "Memory" conformance level | Covers the new operations |

### 0.1.0 to 0.2.0

| 0.1.0 | 0.2.0 | Why |
|---|---|---|
| `cxi_version` | `spec_version` | No branded names on the wire |
| REST base fixed at `/cxi/v1` | Provider-chosen, advertised as `rest_base` | Providers keep their own namespace; consumers discover it |
| MCP tools prefixed `cxi_` | Tools named after operations | Aggregating gateways namespace tools themselves |
| — | `graph`, `augment`, structured tables, A2A and chat passthrough | Context beyond search, and reach into LLM traffic |
| — | `expand`, `max_per_document`, the `truncated` and `pii_redacted` flags, component health | Context assembly and operational readiness |
| — | "Context" conformance level | Covers the new optional operations |

---

## 14. Governance and license

- **License:** the specification text and `spec/cxi.openapi.yaml` are published under the Apache License 2.0. Anyone may implement CXI, in any language and under any license, without asking.
- **Where it lives:** `CXI.md` and `spec/` in this repository. The specification evolves separately from `cx`, which is one implementation. Every release of either says which CXI version it targets.
- **Proposing changes:** open an issue or pull request that changes `CXI.md` and, when message shapes change, `spec/cxi.openapi.yaml`, plus an entry in section 13. A change to a **MUST** needs a conformance check, or a reason why none is possible.
- **Compatibility:** section 10. Before 1.0, a breaking change needs a minor version and a migration note. From 1.0 on, it needs a major version.
- **Names:** following design principle 6, nothing on the wire carries this specification's name. Providers name their own event types and base paths.

## 15. References

### Normative

- BCP 14: RFC 2119 and RFC 8174, requirement key words
- RFC 3339, date and time on the Internet; RFC 3986, URI generic syntax; RFC 8259, JSON
- RFC 6750, OAuth 2.0 bearer token usage
- RFC 7517, JSON Web Key; RFC 7519, JSON Web Token
- RFC 8615, well-known URIs
- RFC 8693, OAuth 2.0 token exchange (the `act` claim)
- RFC 9110, HTTP semantics (`Retry-After`)
- RFC 9457, problem details for HTTP APIs
- RFC 9728, OAuth 2.0 protected resource metadata
- OpenAPI Specification 3.1; JSON Schema 2020-12
- Model Context Protocol, including its authorization specification
- Semantic Versioning 2.0.0

### Informative

- RFC 8414, OAuth 2.0 authorization server metadata; OpenID Connect Discovery 1.0
- RFC 8707, resource indicators for OAuth 2.0
- W3C Trace Context
- CloudEvents 1.0 and its NATS protocol binding
- Standard Webhooks
- JSON-RPC 2.0; Agent2Agent (A2A) protocol
- Container Network Interface (CNI), the model for this specification

