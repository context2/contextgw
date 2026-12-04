# Context Gateway reference

This is the detailed reference for Context Gateway 0.0.7. For a quick start, see the [README](../README.md).

- [Operations](#operations)
- [Every way in](#every-way-in)
- [Access model](#access-model)
- [Memory](#memory)
- [Operating it](#operating-it)
- [Retrieval quality](#retrieval-quality)
- [Pipelines](#pipelines)
- [Plug points](#plug-points)
- [Conformance](#conformance)

## Operations

| Operation | MCP tool | REST |
|---|---|---|
| capabilities | `capabilities` | `GET /cx/v1/capabilities` |
| list_spaces | `list_spaces` | `GET /cx/v1/spaces` |
| search | `search` | `POST /cx/v1/search` |
| fetch_document | `fetch_document` | `GET /cx/v1/documents/{id}` |
| get_related | `get_related` | `GET /cx/v1/chunks/{id}/related` |
| graph | `graph` | `GET /cx/v1/graph` |
| ingest | `ingest` | `POST /cx/v1/documents` |
| delete_document | `delete_document` | `DELETE /cx/v1/documents/{id}` |
| augment | | `POST /cx/v1/augment` |
| tables | `list_tables` | `GET /cx/v1/tables` |
| query_table | `query_table` | `POST /cx/v1/tables/query` |
| ask_table (text-to-SQL) | | `POST /cx/v1/tables/ask` |
| health | | `GET /cx/v1/health` |
| remember | `remember` | `POST /cx/v1/memories` |
| recall | `recall` | `GET /cx/v1/memories?query=&top_k=` |
| forget | `forget` | `DELETE /cx/v1/memories?memory_id=` |
| usage | | `GET /cx/v1/usage` |

## Every way in

| Binding | Endpoint | For |
|---|---|---|
| MCP tools | `/mcp` → `search`, `fetch_document`, … | agents that call tools |
| MCP resources and prompts | `cx://{space}/{document}`, prompt `cited_answer` | MCP clients that attach documents or use prompts |
| REST | `/cx/v1/*` + OpenAPI | services and SDKs |
| LLM context injection | `POST /cx/v1/augment` | gateways with a request callout: send a chat request, get it back with a cited context message added |
| Chat passthrough | `POST /v1/chat/completions` (when `llm.upstream` is set) | point any gateway's LLM route at Context Gateway: it adds context, then forwards (streaming included) |
| A2A | `/.well-known/agent-card.json`, JSON-RPC `message/send` at `/a2a` | agents delegating questions to Context Gateway |
| Discovery | `/.well-known/context-provider` (public) | consumers finding every binding from the origin alone |

Every binding speaks an open standard:

| Concern | Standard |
|---|---|
| Errors | RFC 9457 problem details (`application/problem+json`), with a stable `code` and the `request_id` |
| Authentication | JWT and JWKS (RFC 7519, 7517). Keys come from a file, a URL, or the issuer (`identity.jwks: auto`, using OpenID Connect Discovery or RFC 8414). Delegation uses RFC 8693 `act` |
| Auth challenges | HTTP 401 with `WWW-Authenticate: Bearer resource_metadata=...` (RFC 6750), on REST and MCP alike, and OAuth 2.0 protected resource metadata (RFC 9728) at `/.well-known/oauth-protected-resource` (and `/mcp`). Set `identity.resource` to the public URL when behind a proxy |
| Rate limits | `Retry-After` on 429 (RFC 9110) |
| Tracing | W3C Trace Context: spans join the caller's `traceparent`, and each audit record carries its `trace_id` and `span_id` and is exported as an OTel log event (`cx.audit`) beside the spans (with the `otel` extra) |
| Events | CloudEvents 1.0 on NATS: `cx.audit` events in binary mode, and ingest accepts plain JSON or CloudEvents |
| Webhooks | Standard Webhooks signatures, or GitHub's `X-Hub-Signature-256` |
| A2A | JSON-RPC 2.0 error codes, and no reply to notifications |
| API description | OpenAPI 3.1 at `/cx/v1/openapi.json` |

Context added to LLM requests is permission-filtered for the caller, cited as `[n]`, fenced as reference data, and marked when it looks like prompt injection.

`graph` returns the caller's map of knowledge as partitions: **spaces** hold **documents**, and documents hold **sections**. Each section lists its chunk id and size. Like every other operation, it shows only what the caller may read.

## Access model

```yaml
spaces:
  engineering:
    read: [group:engineering, agent:dev-assistant]   # who may enter the space
    write: [group:engineering]                       # who may ingest or delete
```

Front-matter `acl.read` on a document narrows access further inside its space. A grant is one of `agent:<name>`, `user:<name>`, `group:<name>`, `role:<name>` or `"*"`. Tokens are validated by Context Gateway itself (signature, issuer, audience, expiry), even behind a gateway.

Context Gateway keeps no directory of agents, users or groups: every identity comes from the caller's token, so they are managed wherever tokens are issued (your identity provider, or the console's Connect page and `cx token` when the gateway signs its own).

| Grant | Token claim |
|---|---|
| `agent:<name>` | `sub` |
| `user:<name>` | `act.sub` (RFC 8693 token exchange), or `on_behalf_of` |
| `group:<name>` | each entry of `groups`, and each plain entry of `roles` |
| `role:<name>` | each entry of `roles` written as `role:<name>` |

An agent acting for a user must pass two checks: the agent's own (`agent:<name>` or `"*"`), and the user's (`user:<name>`, the token's groups and roles, or `"*"`). When editing access, the console suggests the grants spaces and admins already use and the agents and users seen calling (`GET /cx/v1/admin/console/grants`).

## Memory

Agents keep what a user tells them across conversations, in the spirit of mem0. A memory belongs to the exact agent and user pair in the token: another user, another agent acting for the same user, or the agent acting alone sees nothing. Memories never show up in knowledge operations (`search`, `list_spaces`, `graph`, `fetch_document`).

- `remember` takes chat messages (only the user's turns count) or one statement.
- `recall` returns the most relevant memories for a query, or lists them newest first without one.
- `forget` deletes one memory by id, or all of them.
- `recall` ranks by relevance, recency and importance. The `llm` plugin rates each memory's importance from 0 to 1; `verbatim` gives 0.5.
- `augment` and the chat passthrough add the caller's relevant memories in their own fenced block. Set `retrieval.memory: false` to skip it, and `retrieval.remember: true` to remember the latest user message.

```yaml
pipeline:
  memory: verbatim   # keep statements as said, replacing near-duplicates
  # memory: llm      # mem0-style: an LLM (llm.upstream) extracts facts and adds, updates or deletes memories
  memory_scope: agent   # or user: every agent acting for the same user shares their memories
  memory_ttl_days: 0    # forget memories untouched for this many days; 0 keeps them
```

Memories are one-chunk documents in a reserved space, carrying a single owner grant. Every backend, search mode and guardrail therefore applies to them unchanged.

## Operating it

| Need | How |
|---|---|
| Sync status and memory counts | `GET /cx/v1/admin/status` (admins: the `admin` grants in `cx.yaml`) |
| Audit log | `GET /cx/v1/admin/audit?agent=&user=&op=&since=&until=&limit=`, newest first; `since` and `until` are ISO 8601 times with a zone |
| Re-index everything | `POST /cx/v1/admin/sync?force=true` |
| Token quota | `limits.tokens_per_day` per agent, counting returned tokens. `GET /cx/v1/usage` shows requests today and what remains; past it, calls get `rate_limited` |
| Result cache | `limits.cache_ttl` seconds. Entries are keyed by the request and the caller's grants, so callers never share one, and any write clears them |
| Space versions | `GET /cx/v1/admin/spaces/{space}/versions`; `POST .../snapshot?label=`, `POST .../rollback?to=v3`, `POST .../resume`. CLI: `cx versions`, `cx snapshot`, `cx rollback --to`, `cx resume` |
| Instant re-sync | Set `pipeline.webhook_secret`, then point the source's webhook at `POST /cx/v1/hooks/{space_id}`. Requests must be signed as Standard Webhooks (`webhook-id`, `webhook-timestamp`, `webhook-signature`; a `whsec_` secret is base64) or GitHub-style (`X-Hub-Signature-256: sha256=<HMAC of the body>`) |

### Web console

The console is an optional module with an admin web UI at `/console`, built with React and WSO2's Oxygen UI.

Its Models page chooses the models (`GET|PUT /cx/v1/admin/console/models`): the LLM provider, embedding model,
reranker, tokenizer, contextualizer, extractor, summarizer, rewriter and memory. They apply at once and are saved,
except the embedding model, which applies after a restart (`POST /cx/v1/admin/console/restart`); every stored chunk is
then re-embedded. A space's chunk size and overlap are set with its chunking (`chunk_size`, `chunk_overlap`).

Its Connect page shows how agents use the gateway and issues agent tokens (`GET /cx/v1/admin/console/connect`,
`POST /cx/v1/admin/console/tokens`: admin-only and audited, only with a local `identity.jwks`; the token is returned
once and never stored).

```bash
make console                     # build it into console/dist (needs Node and pnpm)
cx token console-admin --group cx-admins   # sign in with a token carrying an admin grant
```

```yaml
console:
  enabled: true        # serve /console and its admin endpoints
  allow_install: false # let admins install optional modules from the console; runs pip on this host
  marketplace: https://modules.example.com  # optional: install versioned modules from this R2 bucket
  path: console/dist
  spaces_file: .cx/console-spaces.yaml  # spaces created in the console; cx.yaml is never rewritten
  uploads_dir: .cx/uploads  # files uploaded in the console, a folder per space
  files_root: .        # folder sources must be inside this folder
```

Spaces can be created and edited in the console, with data sources: a folder, GitHub, Confluence or any JSON API, each with a connection test. They are saved to `spaces_file`, loaded at startup, applied at once and synced in the background. Spaces from cx.yaml can be edited too: the change is saved as an override in `spaces_file` (cx.yaml is never rewritten), their own sources are kept or disconnected by position so their credentials never pass through the console, and `POST /cx/v1/admin/console/spaces/{id}/reset` returns one to exactly what cx.yaml says. Disconnecting a source removes the documents it brought in. Deleting a cx.yaml space is remembered across restarts, and the Spaces page offers to restore it (`GET /cx/v1/admin/console/spaces-removed` lists them). Uploads are a data source (`{type: upload}`): each space that connects one gets a folder under `uploads_dir`, managed from the console (`GET|POST|DELETE /cx/v1/admin/console/spaces/{id}/files`, `POST …/folders`), and indexed like a folder source under the source name `upload`. Any document can be read (`GET …/documents/{document_id}`, content after the guardrails, audited) and an uploaded or pushed one removed (`DELETE …/documents/{document_id}`). The guardrail chain set in the console is saved to the same file and replaces `pipeline.guardrails` at startup. So do the other guardrail layers edited in the console (`PUT /cx/v1/admin/console/guardrails/settings`): identity (`auth.issuer`, `audience`, `jwks`), authorization (`policy`, `admin`) and request limits (`rate_per_minute`, `tokens_per_day`, `rate_store`, `webhook_secret`). A change that would refuse the admin making it, by their token or their admin grant, is rejected; URLs with passwords and secrets are only accepted as `env:NAME` references. The console itself never shows cx.yaml: it is the starting configuration, and everything the console can change is changed there. Tokens and auth headers are only accepted as `env:NAME` references, so no secret is ever written to the file.

| Page | What it does |
|---|---|
| Overview | Spaces, guardrails, modules and recent activity |
| Spaces | Documents, data sources (connect, disconnect, reconnect), access, snapshot, roll back and resume versions, and sync or re-index on demand. Updates live |
| Try search | Search as the signed-in principal, permissions and guardrails applied |
| Tables | The CSV tables the signed-in principal may read, queried with SQL or asked in words (text-to-SQL) |
| Knowledge graph | Documents, sections, entities and links as the signed-in principal sees them |
| Quality | The golden-set evaluation against the live spaces (recall, MRR, hit@1, leaks), and the conformance kit run against this gateway |
| Agents | Every agent seen calling, its daily token usage, and its memories by user, which can be forgotten one at a time or all at once |
| Guardrails | Order the chain and turn guardrails on or off, saved and applied at once, and try it on sample text |
| Modules | Optional bundles, whether they are installed and in use, and installing them |
| Marketplace | Every store, connector, parser, guardrail, model and extension by category, with an action for each where the console has one (add or remove a guardrail, connect a source, install a module) |
| Audit log | Recent records, filtered by agent or operation |
| Runtime | Result limits, the result cache, background sync, the keyword language, freshness, memory owner and expiry, versions kept, the golden set, NATS and OpenTelemetry; storage is shown, not changed |
| Settings | Health, version, addresses (console, API, MCP) and components, plus a per-browser switch for live updates |

The console keeps itself current over server-sent events from `GET /cx/v1/admin/console/events` (admin only): a `changed` event follows every write and every finished sync. Syncs run on their schedule, on webhooks, and on demand (`POST /cx/v1/admin/console/sync`, one space or all, optionally re-indexing unchanged documents).

The Runtime page edits `GET|PUT /cx/v1/admin/console/runtime`. Its settings are saved to `spaces_file` and replace the starting ones at startup; they apply at once, except NATS and OpenTelemetry, which connect at startup (the page offers a restart). A new keyword language re-indexes every space. Agents come from `GET /cx/v1/admin/console/agents` and memories are forgotten with `POST /cx/v1/admin/console/memories/forget` (`memory_id`, or `agent` and optionally `user`). `POST /cx/v1/admin/console/evaluate` runs the golden set as each case's own principal, without spending agents' rate limits or quotas; `POST /cx/v1/admin/console/conformance` runs the conformance kit over HTTP as the signed-in admin, with a token that may read nothing minted for the isolation checks when the gateway signs its own. `/console` and `/console/` both open the console.

Every console endpoint (`/cx/v1/admin/console/...`) needs an admin grant and is audited like any other operation. Installing runs `pip install` with only the requirements an extra declares, never an arbitrary package, and only when `allow_install` is set. With `marketplace` set, a module installs as the `cx-module-<name>` wheel published there: the console reads the bucket's `index.json`, picks the newest version whose `requires_cx` range fits this gateway (or the `version` asked for), downloads the wheel, checks its sha256 against the index and only then runs pip on it. The Modules page shows each module's installed and newest version, and offers Update.

### Publishing marketplace modules

`make modules` builds one wheel per module listed in `modules/marketplace.toml` into `dist/modules`, then asks before uploading them to Cloudflare R2 (`UPLOAD=yes` or `UPLOAD=no` answers for it; `make modules-upload` uploads what was built). A module wheel has no code: its dependencies are the extra's requirements from `pyproject.toml`, so pip fetches them from PyPI. Builds are reproducible, so unchanged requirements give the same sha256.

```bash
export R2_ACCOUNT_ID=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... R2_BUCKET=cx-modules  # R2_PREFIX is optional
make modules
```

Published versions are immutable. An upload adds only versions the bucket does not have, and fails if a version already exists with other content: change an extra's requirements, then bump its version in `modules/marketplace.toml`. The bucket holds `index.json` (every module and version, with its sha256, size, requirements, `requires_cx` and publish time), the wheels under `files/`, and a PEP 503 index under `simple/`, so a server without the console can run `pip install --extra-index-url https://modules.example.com/simple cx-module-vector==0.1.0`. Serve the bucket publicly through a custom domain or an `r2.dev` URL, and use that URL as `console.marketplace`. For development, `cd console && pnpm dev` serves the UI on port 3000 and proxies `/cx` to `cx serve` on 8080.

### Space versions

Each sync that changes a space builds the next version (`v1`, `v2`, …) and switches to it only when every connector of the space succeeded. Readers never see a half-built version. A version starts as a copy-on-write copy of the active one on the sync's first write: it shares every unchanged chunk, vector and grant, so only the changed documents take new space. A sync that changes nothing creates no version.

- **Rollback** serves an earlier version at once and *pins* the space: syncs skip it until `resume`, then build on the version being served.
- **Snapshots** freeze the current content as a labelled version that is never pruned; work continues on a copy.
- **Pruning** keeps `versions.keep` versions per space (5 by default) plus every labelled one. `keep: 0` turns versioning off.
- Pushes (`ingest`, NATS) and deletions change the active version in place, and wait for any running sync of the space.
- Other replicas pick up a rollback within about five seconds. Memories are not versioned.
- Storage: one copy of each distinct chunk, plus one small membership row per chunk per version.

## Retrieval quality

| Feature | How | Control |
|---|---|---|
| Semantic by default | `embedder: auto` loads a small local model (MiniLM) when `.[vector]` is installed. Hybrid search (BM25 + vectors, rank fusion) then becomes the default mode | `pipeline.embedder` |
| Contextual chunks | each chunk is indexed and embedded with its document's title and opening lines, so "Rollback" still matches "payments rollback" | `pipeline.contextualizer: lead \| llm \| none` |
| Neighbour expansion | each hit returns with its surrounding chunks, which are permission-checked and never repeated | request `expand: n` (augment uses 1) |
| De-duplication and diversity | near-duplicate chunks are dropped, and results per document can be capped | request `max_per_document` |
| Maximal marginal relevance | trades score for novelty, so the top results cover more distinct content | request `diversity: 0..1` |
| Highlights | each result lists the character spans of the words that matched the query, for highlighting | always on |
| Semantic splitting | long sections split at paragraph, then sentence, then word boundaries (`semantic-text-splitter`) | chunker `max_chars`, `overlap` |
| Document summaries | an LLM-written overview chunk per long document, so broad questions find it | `pipeline.summarizer: llm` |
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

Context Gateway runs on its own with no services. Every other component is opt-in, through `cx.yaml` and an install extra. Anything not configured is not loaded. Each slot also accepts any importable `package.module:Class`, so third-party plugins need no registration.

| Plug point | Default | Built-in options | Install |
|---|---|---|---|
| Storage | SQLite file | Postgres + pgvector (HNSW), Qdrant. SQLite and Postgres share one SQLAlchemy Core store | `.[postgres]`, `.[qdrant]` |
| Connectors | files (`path:`) | `github`, `confluence`, `json` (any JSON API: `url`, `items` JSONPath, `fields` map) | — |
| Parsers | by content type; PDF (`pdf`, page by page) and Word (`docx`) text with no models | `markdown`, `text`, `html`, `csv`, `docling-serve` (Docling as its own service: layout, tables, OCR), `docling` (in process) | `.[documents]`; `.[docling]` |
| Chunker (per space) | `headings` | `whole` (tickets, threads), `code` (definitions) | — |
| Embedder | `auto`: bge-small-en-v1.5, int8 ONNX (34 MB, CPU, no PyTorch); keyword search without the module | `onnx` with another `model`/`file`; any sentence-transformers model, or your fine-tuned one | `.[onnx]`; `.[vector]` |
| Reranker | `auto`: ms-marco-MiniLM-L-6-v2, int8 ONNX (23 MB); off without the module | `onnx`, `cross-encoder` | `.[onnx]`; `.[vector]` |
| Guardrails ([guardrails.md](guardrails.md)) | secrets, prompt injection, hidden text and markup, exfiltration links | `pii-redaction`, `network-pii`, `invisible-text`, `markup-sanitizer`, `exfiltration-links`, `denylist`, `presidio-pii` | `.[presidio]` |
| Tokenizer | `auto`: `tiktoken` when installed, else `chars` | `chars`, `tiktoken` | `.[tiktoken]` |
| Access policy | space grants, then the bundled Open Policy Agent (`deploy/opa`) may narrow them; grants alone when `CX_OPA_URL` is unset | your own Rego in `deploy/opa` (fails closed) | — |
| Rate limits | off | per agent, in-process or shared through Valkey (`CX_VALKEY_URL`, bundled in `deploy/compose.yaml`) | — |
| Events | off | NATS: `cx.ingest` in, `cx.audit` out | `.[nats]` |
| Telemetry | off | OpenTelemetry spans and audit events over OTLP | `.[otel]` |
| Analyzer | `english` | `simple`, `snowball:<language>` | `.[multilingual]` |
| Contextualizer | `lead` | `none`, `llm` | — |
| Entity extractor | `links` | `llm` | — |
| Query rewriter | `conversation` | `llm` | — |
| Memory | `verbatim` | `llm` (mem0-style extraction) | — |
| Summarizer | off | `llm`: a summary chunk for documents over `min_chars` (4000) | — |

Guardrails run on every string returned to an agent, in the order listed. Each is a name, or a dict with `type` and options. The built-in ones, all pure Python:

| Guardrail | Does | Flag | Options |
|---|---|---|---|
| `secrets-redaction` | Removes API keys and tokens (AWS, Google, GitHub, GitLab, Slack and its webhooks, Stripe, npm, PyPI, Hugging Face, SendGrid, Twilio, JWTs), Azure `AccountKey=`, passwords and private keys | `secret_redacted` | none |
| `prompt-injection-scan` | Flags instructions to the model, jailbreak phrasings (developer mode, DAN, unrestricted, override your instructions), orders to send data to a URL and fake `<tool_call>` markup; never changes the text | `possible_prompt_injection` | none |
| `pii-redaction` | Removes emails, phone and card numbers, IBANs and US social security numbers | `pii_redacted` | none |
| `network-pii` | Removes IPv4 and IPv6 addresses | `pii_redacted` | none |
| `invisible-text` | Removes zero-width characters, Unicode tag characters (hidden ASCII) and bidi override and isolate controls | `hidden_text_removed` | none |
| `markup-sanitizer` | Removes HTML comments, `script` and `style` elements and elements hidden with `display:none`, `visibility:hidden` or `hidden`; visible text stays | `markup_removed` | none |
| `exfiltration-links` | Replaces external Markdown and HTML images with their alt text and `[image removed]`, and drops `javascript:` and `data:` URLs and links whose query carries a long opaque payload | `link_neutralized` | `allow_hosts`: hosts (and their subdomains) whose images and links are kept |
| `denylist` | Removes configured terms and patterns; does nothing without options. An invalid regex stops startup with an error | `term_redacted` | `terms`: whole words, any case; `patterns`: regexes; `replacement` (default `[REDACTED]`) |

```yaml
pipeline:
  guardrails:
    - secrets-redaction
    - prompt-injection-scan
    - invisible-text
    - markup-sanitizer
    - type: exfiltration-links
      allow_hosts: [docs.example.com, cdn.example.com]
    - type: denylist
      terms: [Project Falcon, acme-internal]
      patterns: ['\bORD-\d{6}\b']
      replacement: "[REMOVED]"
```

`GET /cx/v1/health` reports each optional component's state (for example `events: connecting | connected`), so orchestrators can wait for readiness.

```yaml
storage:
  backend: qdrant              # or postgres with dsn: env:CX_PG_DSN
  url: http://localhost:6333
events:
  nats: nats://localhost:4222
```

- **Performance.** Reads take no lock. SQLite keeps vectors in memory and scores only the rows the caller may see. Postgres takes the top 1,000 keyword candidates by `ts_rank` (term frequency only) before BM25. Syncs look up all document hashes in one query and embed chunks in batches of 256. `scripts/bench.py` measures search, versioning and sync at any size.
- **Ranking is shared.** Backends only return candidates the caller may see, and BM25 and fusion run in one place. Every backend therefore ranks the same way and passes the same isolation contract (`tests/test_services/test_stores.py`).
- **NATS never blocks.** The connection retries in the background. Search keeps working while NATS is down, and events resume when it returns. Messages on `cx.ingest` look like `{"op": "upsert" | "delete", "space_id", "document_id", "content", "acl"}` and go through the same pipeline as files.

## Conformance

Context Gateway meets every conformance level below. The test suite in `tests/` checks the rules each level demands (isolation, identity, token budgets, error codes, injection flags), and CI runs it against every storage backend. CI also runs the conformance kit against a live server. The kit can check any context provider:

```bash
pip install "cx[conformance]"
cx conformance https://provider.example --token "$TOKEN" --restricted-token "$NARROWER_TOKEN"
```

| Level | Status |
|---|---|
| Core | ✅ every required operation, identity validation, filtering before ranking, citations, audit |
| Standard | ✅ both bindings, token budget, filters, guardrail flags, hybrid search (with an embedder) |
| Extended | ✅ get_related, ingest, delete_document, delegated identity |
| Context | ✅ graph, augment, structured tables |
| Memory | ✅ remember, recall, forget |

`capabilities` reports the modes actually available: `keyword` alone, or `keyword`, `vector` and `hybrid` once an embedder is configured.
