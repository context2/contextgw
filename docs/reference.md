# cx reference

This is the detailed reference for cx 0.0.1, which implements CXI 0.1.0. For a quick start, see the [README](../README.md).

- [Operations](#operations)
- [Every way in](#every-way-in)
- [Access model](#access-model)
- [Retrieval quality](#retrieval-quality)
- [Pipelines](#pipelines)
- [Plug points](#plug-points)
- [Conformance](#conformance)

## Operations

| Operation | MCP tool | REST |
|---|---|---|
| capabilities | `capabilities` | `GET /cxi/v1/capabilities` |
| list_spaces | `list_spaces` | `GET /cxi/v1/spaces` |
| search | `search` | `POST /cxi/v1/search` |
| fetch_document | `fetch_document` | `GET /cxi/v1/documents/{id}` |
| get_related | `get_related` | `GET /cxi/v1/chunks/{id}/related` |
| graph | `graph` | `GET /cxi/v1/graph` |
| ingest | `ingest` | `POST /cxi/v1/documents` |
| delete_document | `delete_document` | `DELETE /cxi/v1/documents/{id}` |
| augment | | `POST /cxi/v1/augment` |
| tables | `list_tables` | `GET /cxi/v1/tables` |
| query_table | `query_table` | `POST /cxi/v1/tables/query` |
| ask_table (text-to-SQL) | | `POST /cxi/v1/tables/ask` |
| health | | `GET /cxi/v1/health` |

## Every way in

| Binding | Endpoint | For |
|---|---|---|
| MCP tools | `/mcp` → `search`, `fetch_document`, … | agents that call tools |
| MCP resources and prompts | `cxi://{space}/{document}`, prompt `cited_answer` | MCP clients that attach documents or use prompts |
| REST | `/cxi/v1/*` + OpenAPI | services and SDKs |
| LLM context injection | `POST /cxi/v1/augment` | gateways with a request callout: send a chat request, get it back with a cited context message added |
| Chat passthrough | `POST /v1/chat/completions` (when `llm.upstream` is set) | point any gateway's LLM route at cx: it adds context, then forwards (streaming included) |
| A2A | `/.well-known/agent-card.json`, JSON-RPC `message/send` at `/a2a` | agents delegating questions to cx |

Context added to LLM requests is permission-filtered for the caller, cited as `[n]`, fenced as reference data, and marked when it looks like prompt injection.

`graph` returns the caller's map of knowledge as partitions: **spaces** hold **documents**, and documents hold **sections**. Each section lists its chunk id and size. Like every other operation, it shows only what the caller may read.

## Access model

```yaml
spaces:
  engineering:
    read: [group:engineering, agent:dev-assistant]   # who may enter the space
    write: [group:engineering]                       # who may ingest or delete
```

Front-matter `acl.read` on a document narrows access further inside its space. A grant is one of `agent:<sub>`, `user:<sub>`, `group:<name>` or `"*"`. Tokens are validated by cx itself (signature, issuer, audience, expiry), even behind a gateway. The end user comes from the `act` claim of an RFC 8693 token exchange.

## Retrieval quality

| Feature | How | Control |
|---|---|---|
| Semantic by default | `embedder: auto` loads a small local model (MiniLM) when `.[vector]` is installed. Hybrid search (BM25 + vectors, rank fusion) then becomes the default mode | `pipeline.embedder` |
| Contextual chunks | each chunk is indexed and embedded with its document's title and opening lines, so "Rollback" still matches "payments rollback" | `pipeline.contextualizer: lead \| llm \| none` |
| Neighbour expansion | each hit returns with its surrounding chunks, which are permission-checked and never repeated | request `expand: n` (augment uses 1) |
| De-duplication and diversity | near-duplicate chunks are dropped, and results per document can be capped | request `max_per_document` |
| Follow-up questions | "and how do I undo it?" borrows the previous turn in `augment` | `pipeline.rewriter: conversation \| llm` |
| Freshness | recent content gets a gentle half-life boost, applied before any reranker | `pipeline.freshness_half_life_days` |
| Multilingual | analyzer per deployment. CJK text is split into character bigrams | `pipeline.analyzer: english \| simple \| snowball:<language>` |
| Knowledge graph | entities (front-matter or LLM) and document links. `graph` returns them, and `get_related` follows them. Links to hidden documents are never shown | `pipeline.extractor: links \| llm` |
| Structured data | CSV files become searchable row groups and read-only SQL tables, under the same ACLs. SQL is `SELECT`-only, time-limited and row-capped. `ask_table` adds text-to-SQL through `llm.upstream` | `limits`, `llm` |

## Pipelines

| Pipeline | Command | What it does |
|---|---|---|
| Ingestion | `cx reindex`, or automatic every `pipeline.sync_interval` seconds | Incremental sync: changed files are re-chunked, deleted files are removed, and ACL changes apply on the next sync |
| Evaluation | `cx eval --min-recall 0.9` | Runs the golden set as real principals. Reports recall@k, MRR and hit@1. Exits non-zero on any leak or a score below the threshold (use it as a CI gate) |
| Training | `cx train --epochs 3` | Fine-tunes the embedding model on your own sections (heading as query, body as passage), then compares keyword-only, base model and tuned model on the golden set |

```bash
pip install -e ".[train]"                        # vector search + training extras
cx train --out models/cx-embedder              # fine-tune, then compare scores
# set pipeline.embedder: ./models/cx-embedder   -> vector and hybrid modes switch on
cx eval --min-recall 0.9 --min-mrr 0.8          # gate the change
```

Nothing is trained on the golden set, so evaluation stays honest. Vector candidates pass the same access checks as keyword matches, and hybrid results are merged by reciprocal-rank fusion. Changing the model re-embeds everything automatically on the next sync.

## Plug points

cx runs on its own with no services. Every other component is opt-in, through `cx.yaml` and an install extra. Anything not configured is not loaded. Each slot also accepts any importable `package.module:Class`, so third-party plugins need no registration.

| Plug point | Default | Built-in options | Install |
|---|---|---|---|
| Storage | SQLite file | Postgres + pgvector (HNSW), Qdrant | `.[postgres]`, `.[qdrant]` |
| Connectors | files (`path:`) | `github`, `confluence` | — |
| Parsers | by content type | `markdown`, `text`, `html`, `docling` (PDF, Office) | `.[docling]` |
| Chunker (per space) | `headings` | `whole` (tickets, threads), `code` (definitions) | — |
| Embedder | off (keyword) | any sentence-transformers model, or your fine-tuned one | `.[vector]` |
| Reranker | off | `cross-encoder` | `.[vector]` |
| Guardrails | secrets, prompt injection | `pii-redaction`, `presidio-pii` | `.[presidio]` |
| Tokenizer | `chars` | `tiktoken` | `.[tiktoken]` |
| Access policy | `grants` (YAML) | `opa` (fails closed) | — |
| Rate limits | off | per agent, in-process or shared through Valkey | `.[valkey]` |
| Events | off | NATS: `cx.ingest` in, `cx.audit` out | `.[nats]` |
| Telemetry | off | OpenTelemetry spans over OTLP | `.[otel]` |
| Analyzer | `english` | `simple`, `snowball:<language>` | `.[multilingual]` |
| Contextualizer | `lead` | `none`, `llm` | — |
| Entity extractor | `links` | `llm` | — |
| Query rewriter | `conversation` | `llm` | — |

`GET /cxi/v1/health` reports each optional component's state (for example `events: connecting | connected`), so orchestrators can wait for readiness.

```yaml
storage:
  backend: qdrant              # or postgres with dsn: env:CX_PG_DSN
  url: http://localhost:6333
events:
  nats: nats://localhost:4222
```

- **Ranking is shared.** Backends only return candidates the caller may see, and BM25 and fusion run in one place. Every backend therefore ranks the same way and passes the same isolation contract (`tests/test_stores.py`).
- **NATS never blocks.** The connection retries in the background. Search keeps working while NATS is down, and events resume when it returns. Messages on `cx.ingest` look like `{"op": "upsert" | "delete", "space_id", "document_id", "content", "acl"}` and go through the same pipeline as files.

## Conformance

`conformance/` is a black-box kit that checks any CXI provider over REST: capabilities, identity, space isolation, citations, no leaks, token budgets, error codes and injection flags. It runs against cx in CI.

```bash
CXI_URL=http://localhost:8080 CXI_SPACE=engineering CXI_WRITER_GRANT=agent:dev-assistant \
CXI_WRITER_TOKEN=$(cx token dev-assistant --group engineering) CXI_OUTSIDER_TOKEN=$(cx token random-bot) \
pytest conformance
```

| Level | Status |
|---|---|
| Core | ✅ every required operation, identity validation, filtering before ranking, citations, audit |
| Standard | ✅ both bindings, token budget, filters, guardrail flags, hybrid search (with an embedder) |
| Extended | ✅ get_related, ingest, delete_document, delegated identity |

`capabilities` reports the modes actually available: `keyword` alone, or `keyword`, `vector` and `hybrid` once an embedder is configured.
