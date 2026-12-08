---
title: Architecture
---

Context Gateway is one process that serves several bindings over a single core. Each operation is implemented once. REST, MCP and A2A only authenticate the caller and pass the request through.

```mermaid
flowchart TB
    subgraph Callers
        AG[Agents and apps]
        GW[AI or API gateway<br/>optional]
    end
    subgraph CX[Context Gateway]
        B[Bindings<br/>REST /cx/v1, MCP /mcp, A2A /a2a,<br/>chat passthrough]
        ID[Identity<br/>JWT and JWKS]
        CORE[Context core<br/>validate, limit, authorize, audit]
        RET[Retrieval]
        GR[Guardrail chain]
        ING[Ingestion pipeline]
        B --> ID --> CORE --> RET --> GR
        ING
    end
    POL[Space grants<br/>and optional OPA]
    ST[(Store)]
    AUD[(Audit log)]
    SRC[Sources]
    AG --> B
    GW --> B
    CORE --> POL
    RET --> ST
    ING --> ST
    CORE --> AUD
    SRC --> ING
```

## Two contracts

The [CXI specification](../reference/specification.md) defines two boundaries:

- **North-bound** (consumer to provider): the operations that agents and gateways call.
- **South-bound** (provider to plug-in): connectors, parsers, chunkers, embedders, stores, rerankers and guardrails, which can be swapped.

## Request flow

```mermaid
sequenceDiagram
    participant A as Agent
    participant B as Binding
    participant C as Context core
    participant P as Policy
    participant S as Store
    participant G as Guardrails
    A->>B: search request with bearer token
    B->>B: validate signature, issuer, audience, expiry
    B->>C: principal and request
    C->>C: rate limit and quota check, validate input
    C->>P: which spaces may this principal read?
    P-->>C: allowed spaces
    C->>S: query scoped to spaces and grants
    S-->>C: visible candidates
    C->>C: rank, rerank, diversify, expand
    C->>G: content and metadata
    G-->>C: redacted text and flags, cut to token budget
    C->>C: write audit record
    C-->>A: cited results
```

[Retrieval](retrieval.md) describes the ranking steps. [Identity and access](identity-and-access.md) describes authentication and authorization.

## Ways in

| Binding | Endpoint | For |
|---|---|---|
| MCP tools | `/mcp` (Streamable HTTP, stateless) | Agents that call tools |
| MCP resources and prompts | `cx://{space}/{document}`, prompt `cited_answer` | MCP clients that attach documents or use prompts |
| REST | `/cx/v1/*`, OpenAPI 3.1 at `/cx/v1/openapi.json`, docs at `/cx/v1/docs` | Services and SDKs |
| LLM context injection | `POST /cx/v1/augment` | Gateways with a request callout: send a chat request, get it back with a cited context message added |
| Chat passthrough | `POST /v1/chat/completions` (needs `llm.upstream`) | Pointing a gateway's LLM route at `cx`: it adds context, then forwards the request |
| A2A | `/.well-known/agent-card.json`, JSON-RPC `message/send` at `/a2a` | Agents delegating questions; answers with search results |
| Discovery | `/.well-known/context-provider` (public) | Consumers finding every binding from the origin |
| Webhooks | `POST /cx/v1/hooks/{space_id}` (needs `pipeline.webhook_secret`) | Source systems asking for an immediate re-sync |
| NATS | `cx.ingest` in, `cx.audit` out (needs `events.nats`) | Event-driven ingestion and audit streaming |

## Operations

| Operation | MCP tool | REST |
|---|---|---|
| `capabilities` | `capabilities` | `GET /cx/v1/capabilities` |
| `list_spaces` | `list_spaces` | `GET /cx/v1/spaces` |
| `search` | `search` | `POST /cx/v1/search` |
| `fetch_document` | `fetch_document` | `GET /cx/v1/documents/{id}` |
| `get_related` | `get_related` | `GET /cx/v1/chunks/{id}/related` |
| `graph` | `graph` | `GET /cx/v1/graph` |
| `ingest` | `ingest` | `POST /cx/v1/documents` |
| `delete_document` | `delete_document` | `DELETE /cx/v1/documents/{id}` |
| `augment` | none | `POST /cx/v1/augment` |
| `list_tables` | `list_tables` | `GET /cx/v1/tables` |
| `query_table` | `query_table` | `POST /cx/v1/tables/query` |
| `ask_table` | none | `POST /cx/v1/tables/ask` |
| `remember` | `remember` | `POST /cx/v1/memories` |
| `recall` | `recall` | `GET /cx/v1/memories` |
| `forget` | `forget` | `DELETE /cx/v1/memories` |
| `usage` | none | `GET /cx/v1/usage` |
| `health` | none | `GET /cx/v1/health` |

The MCP tools expose a subset of the REST options. For example, the MCP `search` tool does not take `expand`, `max_per_document` or `diversity`. See the [REST API reference](../reference/rest-api.md) and the [MCP guide](../userguide/mcp.md).

## Open standards on the wire

| Concern | Standard |
|---|---|
| Errors | RFC 9457 problem details (`application/problem+json`) with a stable `code` and the `request_id` |
| Authentication | JWT and JWKS (RFC 7519, 7517); keys from a file, a URL, or discovery (OpenID Connect Discovery or RFC 8414); delegation through the RFC 8693 `act` claim |
| Auth challenges | HTTP 401 with `WWW-Authenticate: Bearer resource_metadata=...` (RFC 6750), and protected resource metadata (RFC 9728) at `/.well-known/oauth-protected-resource` |
| Rate limits | `Retry-After` on 429 (RFC 9110) |
| Tracing | W3C Trace Context: spans join the caller's `traceparent`, and audit records carry `trace_id` and `span_id` |
| Events | CloudEvents 1.0 on NATS |
| Webhooks | Standard Webhooks signatures, or GitHub's `X-Hub-Signature-256` |
| A2A | JSON-RPC 2.0 error codes, no reply to notifications |

## Ingestion

```mermaid
flowchart LR
    C[Connector] --> P[Parser<br/>by content type] --> CH[Chunker<br/>per space] --> E[Enrich<br/>context, links, summary] --> EM[Embedder<br/>optional] --> S[(Store)]
    PUSH[ingest API or NATS] --> P
```

- Sync runs at startup, every `pipeline.sync_interval` seconds, on a signed webhook, on `cx reindex`, and when an admin asks for it.
- Sync is incremental: unchanged documents are skipped, and access-list changes apply on the next sync.
- A document disappears only when the connector that listed it succeeded. A partial listing never deletes anything.
- With versioning on, a sync builds a new [space version](concepts.md#space-versions) and switches to it only if every connector of the space succeeded.
- If `pipeline.ingest_on_flag` is `quarantine`, chunks flagged as prompt injection are never indexed.

## Plug points

`cx` runs on its own with no external services. Other components are opt-in through `cx.yaml` and an install extra. Each slot also accepts any importable `package.module:Class`, so third-party plug-ins need no registration. See [plug-ins](../developers/plugins.md) and [optional modules](../installation/optional-modules.md).

| Plug point | Default | Built-in options | Extra |
|---|---|---|---|
| Storage | SQLite file | Postgres with pgvector (HNSW), Qdrant | `postgres`, `qdrant` |
| Connectors | files (a space's `path`) | `github`, `github-issues`, `gitlab`, `confluence`, `jira`, `notion`, `slack`, `sitemap`, `sharepoint`, `google-drive`, `s3`, `zendesk`, `servicenow`, `json`, `upload` (console) | none |
| Parsers | by content type | `markdown`, `text`, `html`, `csv`, `pdf`, `docx`, `docling-serve`, `docling` | `documents` (`pdf`, `docx`), `docling` |
| Chunker (per space) | `headings` | `whole`, `code` | none |
| Embedder | `auto` | `onnx`, any sentence-transformers model | `onnx`, `vector` |
| Reranker | `auto` | `onnx`, `cross-encoder` | `onnx`, `vector` |
| Tokenizer | `auto` | `tiktoken`, `chars` | `tiktoken` |
| Guardrails | see [Guardrails](guardrails.md) | `pii-redaction`, `network-pii`, `presidio-pii`, `denylist` and other content rules, plus `injection-classifier`, `safety-classifier`, `remote` | `presidio`, `onnx` |
| Access policy | space grants | `grants`, `opa` | none |
| Rate-limit store | in process | Valkey or Redis | none |
| Events | off | NATS | `nats` |
| Telemetry | off until `telemetry.otlp_endpoint` is set | OpenTelemetry over OTLP | none |
| Analyzer | `english` | `simple`, `snowball:<language>` | `multilingual` for Snowball |
| Contextualizer | `lead` | `none`, `llm` | none |
| Entity extractor | `links` | `llm` | none |
| Query rewriter | `conversation` | `llm` | none |
| Memory | `verbatim` | `llm` | none |
| Summarizer | off | `llm` | none |

The `auto` values depend on what is installed. See [Retrieval](retrieval.md#models). The `llm` options need `llm.upstream`.

## Storage and isolation

Backends only return candidates that the caller may see. BM25 and rank fusion run in one shared place, so all three backends follow the same ranking and isolation contract.

- **SQLite** (default): one file, FTS5 for keywords, and an in-memory vector matrix where only the caller's rows are scored.
- **Postgres**: `tsvector` and pgvector with HNSW. Keyword search takes the top 1,000 candidates by `ts_rank` (term frequency only) before BM25.
- **Qdrant**: native vector search, filtered on a grants payload before scoring.

## Deployment shapes

| Shape | Where to read |
|---|---|
| From source | [From source](../installation/from-source.md) |
| Docker Compose with OPA, Valkey, OpenTelemetry Collector and Jaeger | [Docker Compose](../installation/docker-compose.md) |
| Kubernetes, namespace `cx-system` | [Kubernetes](../installation/kubernetes.md) |
| Behind agentgateway, Kong or WSO2 AI Gateway | [AI gateways](../userguide/ai-gateways.md) |

A gateway in front decides only whether an agent may reach `cx`. Forward (or exchange) the caller's token, because `cx` validates it again and makes every access decision itself.

## Source layout

| Path | Contents |
|---|---|
| `src/` | The core `cx` package: contracts, operations and bindings |
| `modules/` | Plug-ins, installed as `cx.<module>`: `providers`, `guardrails`, `models`, `extensions` |
| `console/` | The web console |
| `spec/` | The CXI OpenAPI document |
| `deploy/` | Compose file, gateway stacks and Kubernetes manifests |
| `examples/` | Sample knowledge spaces and a golden question set |
| `tests/`, `scripts/` | Test suites, smoke test and benchmarks |
