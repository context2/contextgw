# Changelog

All notable changes to Context Gateway are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Update and uninstall marketplace modules, in the console and with `cx module list|install|update|uninstall`.
  Uninstalling is refused while anything uses the module, and removes the packages only it installed.
- Module dependencies are pinned: each published version's lock, in the signed index, gives every package's exact
  version and file hashes for each supported platform, and modules install with `pip --require-hashes --no-deps`.
- At startup, installed modules whose `requires_cx` the gateway does not meet are blocked from loading.
- `CX_MODULES` bakes modules into the Docker image; `scripts/modules.py mirror` and `console.marketplace_offline`
  serve sites without internet access.
- Sync status names connector modules a space needs (`not_installed`), and the console offers to install them.
- `modules/marketplace.toml` describes every module (version, title, description, plugins), and code module wheels
  register their plugins as `cx.plugins` entry points, so new modules load without a cx release.
- CI checks that the cx wheel ships no module code and stays within a size budget, and tests fail when a module
  changes without a version bump.

### Changed
- Modules install only from a marketplace; the console no longer falls back to pip extras from PyPI.
- `onnx` and `quality` are 0.1.1, since their requirements changed after 0.1.0.

### Changed
- Connectors other than local folders and console uploads are no longer part of cx. Each is a marketplace module
  (`github`, `confluence`, `gitlab`, `jira`, `notion`, `slack`, `sitemap`, `json-api`, `sharepoint`, `google-drive`,
  `s3`, `zendesk`, `servicenow`) whose wheel carries the connector's code, installed only from a marketplace. Install
  the modules your spaces use before upgrading. A space whose connector module is missing logs which module to install
  and treats that source as failed, so nothing is deleted. `jsonpath-ng` is no longer a core dependency.

### Added
- Connectors that copy permissions from the source: `sharepoint` (SharePoint and OneDrive through Microsoft Graph),
  `google-drive`, `zendesk` (Help Center user segments) and `servicenow` (Knowledge user criteria). A document whose
  permissions cannot be mapped to a grant is skipped rather than made public.
- An `s3` connector for S3, R2, MinIO and Cloud Storage, with request signing built in and access per key prefix.
- A `github-issues` connector for issues, pull requests and discussions, with comments. A private repository needs
  `acl`.

## [0.0.8] - 2026-12-08

### Added
- Connectors for GitLab, Jira Cloud, Notion, public Slack channels and websites listed in a sitemap.
- Token scopes `cx:search`, `cx:read`, `cx:write` and `cx:admin` limit operations (`cx token --scope`).
- The Docker image includes the web console.
- `cx eval --compare <setting>=a,b` scores retrieval settings side by side.
- An Access page in the console, loading skeletons in place of placeholder dashes, `SECURITY.md`, dependency
  scanning, and a workflow that publishes the image to GHCR on a version tag.
- `POST /cx/v1/admin/console/explain`: why a caller can or cannot read a document.
- An `openai` embedder for any OpenAI-compatible `/embeddings` endpoint, with no extra: it uses `llm.upstream`
  by default, takes `dimensions` to shorten text-embedding-3 vectors, and `hyde: true` embeds each question with a
  short hypothetical answer from `llm.model`.
- A Kubernetes deployment in `deploy/k8s`: the gateway pod with OPA and OpenTelemetry Collector sidecars, and
  Valkey and Jaeger beside it.
- Guardrails, described on the documentation site: an outbound address guard, checks on chat passthrough replies,
  input size limits, per-user rate limits, an ONNX injection classifier, safety-classifier and remote guardrails,
  quarantine at ingest, a memory write gate, source trust levels, spotlighting, flags in the audit log, look-alike
  character normalisation, more secret patterns and Presidio mask and hash modes.
- More content guardrails, all pure Python: `invisible-text` (zero-width, Unicode tag and bidi characters),
  `markup-sanitizer` (HTML comments, scripts, styles and hidden elements), `exfiltration-links` (external images,
  `javascript:` and `data:` URLs and payload-carrying links, with `allow_hosts`), `denylist` (`terms`, `patterns`,
  `replacement`) and `network-pii` (IPv4 and IPv6). Secret redaction also covers Slack webhooks, npm, PyPI, Hugging
  Face, SendGrid and Twilio keys, Azure storage keys and Stripe test keys; `pii-redaction` covers IBANs; and the
  prompt-injection scan flags jailbreak phrasings, orders to send data to a URL and fake tool-call markup. New flags:
  `hidden_text_removed`, `markup_removed`, `link_neutralized` and `term_redacted`.
- A module marketplace on Cloudflare R2. `make modules` builds a versioned `cx-module-<name>` wheel for each module
  in `modules/marketplace.toml` (its dependencies are the extra's requirements, and builds are reproducible), then
  asks before uploading them with `make modules-upload`. Published versions are immutable, and the bucket's
  `index.json` tracks every version with its sha256, requirements and supported Context Gateway range, next to a
  PEP 503 index for plain pip. With `console.marketplace` set, the console installs modules from there, checking each
  wheel's sha256 before pip runs, and shows installed and newest versions with an Update action.
- Token management on the console's Settings page: every token the gateway signs, from the console or `cx token`,
  carries a `jti` and is recorded (never the token itself) in `tokens.json` next to the key set. Admins list them
  with their status (`GET /cx/v1/admin/console/tokens`), revoke one so it is refused from its next request
  (`POST .../tokens/{id}/revoke`), or renew one, which issues the same access for a new lifetime and revokes the
  old token (`POST .../tokens/{id}/renew`). Tokens from an identity provider are managed there.
- Everything the gateway can do is now in the console. A Runtime page edits result limits, the result cache,
  background sync, the keyword language, freshness, memory owner and expiry, versions kept, the golden set, NATS and
  OpenTelemetry (`GET|PUT /cx/v1/admin/console/runtime`). Spaces sync or re-index on demand
  (`POST /cx/v1/admin/console/sync`). New pages: Tables (SQL and text-to-SQL), Knowledge Graph, Quality (golden-set
  evaluation and the conformance kit) and Agents (daily token usage, and every agent's memories, which can be
  forgotten).
- A Models page in the console: the language model provider (OpenAI-compatible URL, model, and API key as an
  `env:NAME` reference), the embedding model, reranker and token counting, and the indexing and conversation steps
  (passage context, knowledge graph, summaries, follow-up questions, memory). Choices apply at once and are saved;
  a change to indexing re-indexes every space. The embedding model changes when the gateway restarts, which the
  console can do (`POST /cx/v1/admin/console/restart`); every stored passage is then re-embedded, including pushed
  documents, and vector search skips vectors left by an earlier model until then.
- Chunk size and overlap per space, set in the console alongside the chunking strategy.
- Context Gateway runs with no configuration file: it starts with local development sign-in (keys made on first
  run), no spaces, admins in group `cx-admins` and the console on, so everything else can be set up in the console.
  A file that leaves out `identity` or `spaces` loads too; a file named with `-c` that does not exist is still an error.
- Access editing in the console suggests the grants spaces and admins already use, and the agents and users seen
  calling (`GET /cx/v1/admin/console/grants`). A plain name typed there is a group, as in a token's `groups` claim.
- A Connect page in the console: issue an agent token (name, groups, the user it acts for, and how long it lasts),
  then copy ready-made examples for MCP clients, the REST API, an AI gateway (`augment` or the chat passthrough) and
  A2A, filled in with this gateway's address and the new token. Tokens are issued only when the gateway signs its own
  (a local `identity.jwks`), by `POST /cx/v1/admin/console/tokens`; they are shown once and never stored.
- A web console (`console/`, React and Arco Design), served at `/console` when `console.enabled` is set in
  cx.yaml. Build it with `make console`. Its pages: overview, spaces (snapshot, roll back, resume), search as the
  signed-in principal, guardrails (all four layers in request order, each edited on its own page and applied live: identity, authorization and request limits, whose cx.yaml values are only the starting point, and the content chain to reorder and try on sample text; a change that would lock out the admin making it is refused, and secrets are env:NAME references only), modules (installing optional
  ones), a marketplace of every part by category, the audit log and settings (health, version, components). Pages stay
  current over server-sent events (`/cx/v1/admin/console/events`) instead of a sync button. Its backend is the `cx.extensions.console` module, and
  every endpoint is admin-only and audited. Installing modules runs pip with an extra's own requirements, only when
  `console.allow_install` is set.
- Spaces and data sources managed from the console: create, edit and delete spaces (access grants, chunking, and
  folder, GitHub, Confluence or JSON API sources with a connection test), view each space's documents, versions and
  access, with search, filters, sorting and pagination. Console spaces live in `console.spaces_file`, never in
  cx.yaml. Spaces from cx.yaml are editable too, as overrides in the same file, with a reset back to cx.yaml. Secrets are `env:NAME` references only, and folders must sit inside `console.files_root`.
- Uploads as a data source, with folders: connect an Upload source to a space, then create folders and upload
  Markdown, text, CSV, HTML, and PDF or Word (with the docling module) into them from the space's Files tab, up to
  10 MB each. Files live in the space's own folder under `console.uploads_dir`, are indexed like any other source,
  and deleting a file or folder removes its documents. Any document can be opened to read its content as an agent
  would receive it, after the guardrails, and to see how it was chunked.
- Audit records join OpenTelemetry: each one carries the `trace_id` and `span_id` of the request's span (the caller's
  trace when it sends `traceparent`), and with the `otel` extra goes out over OTLP as a `cx.audit` log event in that
  trace. `GET /cx/v1/admin/audit` takes a time range (`since`, `until`). The console's audit log shows it all: a time
  range, search, column filters, UTC or local time, download as JSON lines, and rows that open into the full record.
- Open standards on every binding:
  - RFC 9457 problem details for every error (`application/problem+json`), with `code` and `request_id`. The earlier
    `error` object stays, so existing clients keep working.
  - MCP authorization: `/mcp` answers a missing or invalid token with HTTP 401 and a `WWW-Authenticate: Bearer
    resource_metadata=...` challenge (RFC 6750). REST does the same.
  - OAuth 2.0 protected resource metadata (RFC 9728) at `/.well-known/oauth-protected-resource` and `.../mcp`.
    `identity.resource` pins the public URL behind a proxy.
  - `identity.jwks: auto` finds the signing keys from the issuer (OpenID Connect Discovery, then RFC 8414).
  - `Retry-After` on 429 responses (RFC 9110).
  - W3C Trace Context: with the `otel` extra, spans join the caller's `traceparent`.
  - CloudEvents 1.0 on NATS: audit records carry `ce-*` headers (type `cx.audit`), and `cx.ingest` also accepts
    structured CloudEvents.
  - Standard Webhooks signatures on `/cx/v1/hooks/{space_id}`, next to GitHub's `X-Hub-Signature-256`.
  - JSON-RPC 2.0 errors on `/a2a` (`-32700`, `-32600`, `-32601`), and no reply to notifications.
- Discovery: a public `/.well-known/context-provider` document, and `endpoints` in `capabilities`.
- A conformance kit, `cx conformance <url> --token ... [--restricted-token ...]` (the `conformance` extra). It checks
  any context provider over HTTP for discovery, response schemas, errors, auth challenges over REST and MCP, token
  budgets and isolation, and reports the levels met.
- Provider resilience (`cx.providers.resilience`). HTTP connectors and the LLM client get timeouts and up to three
  tries on connection errors, timeouts, 429 and 5xx, backing off and honouring `Retry-After` up to 10 seconds. Each
  host has a circuit breaker: after five failures in a row its calls fail fast for 30 seconds, then one trial call
  decides. A sync whose provider is failing changes nothing and keeps serving the active version, and providers on
  other hosts are unaffected.
- An OPA circuit breaker: after three failures in a row, requests are denied at once for 10 seconds instead of
  waiting on OPA each time.
- Tests for connector credential isolation (`tests/test_security/test_providers.py`). Each credential reaches only
  its own source, is dropped on cross-origin redirects, and never appears in results, citations, the audit log, sync
  status or logs.

### Changed
- Environment variables drop the `CX_` prefix: `OPA_URL`, `VALKEY_URL`, `OTLP_ENDPOINT`, `PG_DSN`, `NATS_URL`,
  `QDRANT_URL`, `WEBHOOK_SECRET`, `EGRESS_ALLOW` and `EGRESS_BLOCK_PRIVATE`. `CX_CONFIG`, `CX_TOKEN` and
  `CX_RESTRICTED_TOKEN` become `GATEWAY_CONFIG`, `GATEWAY_TOKEN` and `GATEWAY_RESTRICTED_TOKEN`. Rename them in
  existing deployments.
- The admin group is `admins`, not `cx-admins`. Issue new admin tokens with `--group admins`.
- The Kubernetes namespace is `cx-system`, and resource and gateway stack names drop the `cx-` prefix.
- The documentation is a website in `docs/website`, published at https://cxt2.xyz. It replaces the files in `docs/`.
- Repository links point to the `context2` organisation.
- Valkey is a core dependency and bundled in `deploy/compose.yaml`. With `CX_VALKEY_URL` set, request counts,
  rate limits and token quotas are kept in Valkey. `/cx/v1/usage` and the Agents page show requests today.
- The console is built on Arco Design, in Context Gateway's colours, with dark mode, Arco icons and English text
  throughout. Modules is now a view of the Marketplace (`#/modules` still works), Knowledge Graph is now Graph, Try
  Search sits under Connect, and the Guardrails page shows the four layers as a request pipeline.
- `/console` opens the console without a trailing slash.
- Background sync can be turned on, off or retimed while the gateway runs.
- The distribution package is now `cx`, so extras install as `pip install "cx[vector]"`. The product is still
  Context Gateway. Reinstall an editable checkout (`pip install -e .`) to pick up the new name.
- `capabilities` and `health` no longer report a specification version.
- Timeouts: 5 seconds for JWKS fetches (was 30), 10 seconds for the Qdrant client, a 10-second connect timeout for
  Postgres (with `pool_pre_ping`) and for the chat passthrough upstream.
- Citation URLs from connectors (`source_url`) never carry credentials: `user:password@` and query parameters such as
  `api_key`, `token` or `sig` are removed.
- Connector failures are logged as one redacted line instead of a traceback, since provider errors can quote
  credentialed URLs.
- LLM errors no longer echo the upstream's error text.

### Fixed
- A source whose listing comes back empty now has its old documents pruned; a folder source whose folder is
  missing counts as a failure, so it never deletes anything.
- The bundled OPA policy loads, and the gateway Compose stacks include the services they depend on.
- Documentation pages open directly at their URLs.

### Removed
- `console.demo` and `/cx/v1/console/demo-token`: the console always signs in with a token. A leftover `demo` key in
  cx.yaml is ignored.

### Security
- Search results no longer carry `metadata.context`, which could return a secret that redaction missed.
- `cx.yaml` sets `console.allow_install: false`.
- The marketplace index must be signed (Ed25519) and unexpired: set `console.marketplace_key`, and
  `MARKETPLACE_SIGNING_KEY` when publishing.
- The console keeps its token in an HttpOnly, SameSite=Strict cookie instead of `sessionStorage`.
- The audit log is hash chained, keyed with `AUDIT_KEY` when set. `cx audit-verify` checks it.
- `cx.yaml` now also runs `invisible-text`, `markup-sanitizer` and `exfiltration-links`, and rejects flagged memories.
- Chat passthrough replies are guarded and their tokens count against the quota. Streams are held until complete;
  `llm.guard_output: false` relays them unchecked.
- Per-minute rate limits use a sliding window.

## [0.0.7] - 2026-11-19

Security and guardrails: a security suite that runs on every storage backend, the fixes it found, and a core that
keeps everything optional in modules.

### Added
- `tests/test_security/`, the 0.0.7 security suite. It covers authentication (signatures, `alg: none`, HMAC key
  confusion, JWKS rotation from a file and a URL, expired and malformed tokens, issuer, audience, RFC 8693 `act`, and
  spoofed identity headers on REST, MCP and A2A), and authorization (space and document ACLs in every search mode,
  agent and user intersection, groups and roles, OPA failing closed, revocation, isolation before ranking and in BM25
  statistics, filtering before candidate selection, and cross-space and cross-tenant attempts). It also covers AI
  safety (secrets, PII, prompt injection, malicious documents, memory poisoning, citations and provenance) and
  auditing. Every authorization, safety and audit test runs on SQLite, Qdrant and Postgres, and one test checks that
  the backends answer alike.
- Audit records list each policy decision of the request (`"policy": {"allow": ["read:company"], "deny":
  ["read:finance"]}`), denials included.
- `remember` returns `flags` for each memory, so an attempt to plant instructions shows up at once. Flagged memories
  are marked inside the `augment` memory block too.
- `query_table` and `ask_table` return `flags`.
- More secret patterns (AWS session keys, Google API keys, GitLab and GitHub app tokens, Stripe restricted keys, JWTs,
  passwords in connection URLs), US social security numbers in `pii-redaction`, and more prompt-injection patterns
  (`reveal the system prompt`, chat-template tokens, `[INST]`).

### Changed
- **The core is `src/`, and everything optional is a module in `modules/`**, installed as `cx.<module>`. The four
  modules are `providers` (SQL and Qdrant stores, the files, SaaS and JSON connectors, NATS events, memory plugins),
  `guardrails` (identity, authorization, request limits, content), `models` (the LLM client, embedders, rerankers,
  tiktoken, LLM enrichment, Docling) and `extensions` (evaluation and fine-tuning, A2A, OpenTelemetry). Built-in
  plugin names in `cx.yaml` are unchanged. Import paths change, for example `cx.core.security` →
  `cx.guardrails.identity`, `cx.db.sql` → `cx.providers.sql` and `cx.services.ingest.connectors` →
  `cx.providers.files`, `.saas` and `.apis`.
- The CI line budget now covers the core only and drops to 3,000 lines. `src/` is about 2,300 lines.
- Pushed documents (`ingest`, NATS) always carry `source` and `source_url` set by cx. Metadata can no longer
  override them.
- A space grant revoked in `cx.yaml` or OPA now applies at once, even with `limits.cache_ttl`. Cached results are
  keyed by the caller's resolved spaces.
- The OPA policy denies any answer but a literal `true`, including non-JSON replies, and no longer caches failures.
  Unknown policy actions are denied.
- Requests containing NUL bytes are rejected as `invalid_request` on every backend. Before, Postgres failed with an
  internal error.

### Fixed
- **Metadata bypassed the content guardrails.** Titles, heading paths and the indexed document lead were returned
  unredacted in search, fetch, graph and citations. So were table cells. Guardrails now apply to every returned string.
- **Group claims could name other principals.** A `groups` or `roles` entry such as `user:alice` or `agent:x` was
  kept as that grant. Only `group:` and `role:` prefixes pass now, and anything else becomes a group.
- **Removed JWKS keys kept verifying.** Signing keys fetched from a JWKS URL were cached for the life of the
  process. Now the key set is cached for five minutes, and an unknown kid fetches it again.
- Tokens with a non-list `groups` or `roles`, an empty or non-string `sub`, or a malformed `act` are rejected.
  Before, a string `groups` claim became one group per character.
- A token without a `kid` is tried against every key in a local key file, not just the first.
- Denied requests had no policy decisions in their audit record.
- Qdrant returned chunks of equal `seq` in a random order.
- `pip install -e .` failed on current hatchling. Editable installs now go through `.editable/cx`.
- CI now installs the `multilingual` extra its snowball tests need.

## [0.0.6] - 2026-11-18

Performance work across the store, sync and tables, and the package is renamed from `cxd` to `cx`.

### Changed
- **The Python package is now `cx`** (`from cx.core ...`, plugin paths `cx.services...`). No `cxd` name remains.
- Versions are copy-on-write. SQL content rows are immutable and shared through a membership table, so a version copy writes one small row per chunk, and history costs only the changed documents. Qdrant points list the versions holding them, so copies rewrite payloads, never vectors.
- Reads take no lock. Only writes are serialized.
- SQLite vector search keeps all vectors in an in-memory matrix, scores only the caller's visible rows, and then fetches just the top hits.
- Postgres keyword search takes the top 1,000 candidates by `ts_rank` before BM25. `ts_rank` uses term frequency only, so hidden documents still can't influence ranking.
- `get_related` finds documents that share an entity with one indexed query instead of scanning every chunk.
- Sync reads every document's hash and source in one query per space, and embeds chunks in batches of 256 across documents.
- CSV tables are parsed once per file version.
- Qdrant `stats` and lookups fetch only the payload fields they need.
- Tables are renamed `cx_*` (SQL), and Qdrant payloads use `spaces` in place of `space_id`, so existing indexes rebuild on first start.

### Added
- `scripts/bench.py`: seeds N chunks, then reports p50 and p95 for keyword, vector and hybrid search, an unchanged-sync check, and a version copy, on SQLite or Postgres.

## [0.0.5] - 2026-11-18

Versioned spaces, and one SQLAlchemy Core store for SQLite and Postgres.

### Added
- Space versions. Each sync that changes a space builds the next version and activates it only if every connector succeeded. Up to `versions.keep` versions are kept per space (5 by default; 0 turns versioning off), plus labelled snapshots, which are never pruned.
- Rollback, snapshot and resume, through the admin API (`/cx/v1/admin/spaces/{space}/versions`, `.../snapshot`, `.../rollback?to=`, `.../resume`) and the CLI (`cx versions`, `cx snapshot`, `cx rollback --to`, `cx resume`). A rollback pins the space, so syncs skip it until it is resumed.
- `version` in each space's sync status.

### Changed
- SQLite and Postgres share one store built on SQLAlchemy Core (`db/sql.py`), which replaces the hand-written SQL in `db/sqlite.py` and `db/postgres.py`. Grants now live in an indexed table on both. Tables are renamed (`cxd_*`), so existing indexes rebuild on first start.
- Chunk ids are unique per space, not globally, so they stay stable across versions. Qdrant point ids now include the space.
- Pushes and deletions wait for a running sync of the same space.
- New dependencies: `sqlalchemy`, and `pgvector` in the `postgres` extra.

### Fixed
- The stores imported their contract from the removed `db.base` module, so no store could load after the move to `src/`.

## [0.0.4] - 2026-11-18

Operations, memory and retrieval features, plus libraries in place of hand-written code. All changes are additive on the wire. The package grows to about 3,200 lines, and the CI line budget rises to 3,500.

### Added
- Memory scopes: `pipeline.memory_scope: user` shares a user's memories across every agent acting for them. The default stays `agent`.
- Memory expiry: `pipeline.memory_ttl_days` forgets memories that went untouched for that long.
- Memory importance: `recall` ranks by relevance, recency and importance. The `llm` memory plugin rates importance from 0 to 1.
- Admin API: `GET /cx/v1/admin/status` (per-space documents and last sync, memory counts per owner), `GET /cx/v1/admin/audit` (filter by agent, user and operation) and `POST /cx/v1/admin/sync?force=true` (re-index everything).
- Token quotas: `limits.tokens_per_day` per agent, counting returned tokens. `GET /cx/v1/usage` reports what remains. `augment` now returns `usage` too.
- A result cache: `limits.cache_ttl` caches search results, keyed by the request and the caller's grants, and clears on every write.
- Webhooks: `POST /cx/v1/hooks/{space_id}`, signed with an HMAC (`X-Hub-Signature-256`, as GitHub sends it) under `pipeline.webhook_secret`, re-syncs that space at once.
- Highlights: every search and recall result lists the character spans of the words that matched the query.
- Maximal marginal relevance: `diversity` (0 to 1) on `search` and `augment` trades score for novelty.
- Document summaries: `pipeline.summarizer: llm` indexes an overview chunk for long documents.
- A `json` connector for any JSON API: a URL, a JSONPath to the records, and JSONPaths for each field.

### Changed
- Long sections split at paragraph, sentence and word boundaries (`semantic-text-splitter`). This change and summaries both re-index each document on its next sync.
- Libraries replace hand-written code: `httpx` and `python-frontmatter` in connectors, `joserfc` for development keys, `cachetools` for the OPA decision cache (now bounded), and `ranx` for evaluation metrics (install `.[quality]` to run `cx eval`).
- LLM-backed plugins share an `LlmPlugin` base in `cxd.core.llm`.
- `POST /cx/v1/admin/sync` takes `?force=true`.
- The code moves from `src/cxd/` to `src/`. It still installs and imports as `cxd`, so import paths are unchanged.

## [0.0.3] - 2026-11-18

Context Gateway now has a memory layer. All changes are additive, so 0.0.2 clients keep working. The Python package moves to `src/cxd/`, which changes import paths.

### Added
- Memory, in the spirit of mem0: `remember`, `recall` and `forget` over REST (`/cx/v1/memories`), MCP and `capabilities`. A memory belongs to exactly one agent acting for one user. It never appears in knowledge operations.
- `augment` and the chat passthrough add the caller's relevant memories in their own fenced block. Set `retrieval.memory: false` to skip it, and `retrieval.remember: true` to remember the latest user message.
- A `memory` plug point (`pipeline.memory`): `verbatim` (the default; it replaces near-duplicates) or `llm` (an LLM extracts facts, then adds, updates or deletes memories).
- The memory operations, their REST paths, and a "Memory" conformance level.
- `LICENSE` (Apache 2.0, copyright CXT2), a copyright header in every source file, and a `Makefile`.
- A CI gate that keeps `src/` under 3,000 lines of Python until 1.0.

### Changed
- The plugin protocols are now used as type contracts in the pipeline and the context.
- The Python package is now `cxd` (imported as `from cxd.core ...`). The product, the `cx` command, `cx.yaml` and the `/cx/v1` API are unchanged.
- The repository follows a standard layout: the package lives in `src/cxd/` (`api/`, `core/`, `gateway/`, `services/`, `db/`), deployment files in `deploy/`, sample data in `examples/`, the smoke test in `scripts/`, and tests in `tests/test_api/` and `tests/test_services/`. Imports move accordingly, for example `cxd.services.context`, `cxd.db.crud` and `cxd.core.security`. Plugin names in `cx.yaml` are unchanged.
- The product is now named Context Gateway, and its distribution package is `context-gateway`. `cx` remains its short name: the `cx` command, `cx.yaml`, `/cx/v1`, `cx://` and the `cx` token audience are unchanged.
- The CLI is built on Typer, rate limits on `limits`, and the HTML parser on `markdownify`. HTML emphasis now survives as Markdown (`**bold**`).
- Plugins receive the configuration when their constructor takes a `cfg` argument. `accepts_context` is no longer needed.
- A `null` value in `cx.yaml` now falls back to that setting's default.
- Stores share one implementation of `doc_hash` and `documents`, so each backend implements two methods fewer.

### Removed
- The bundled conformance kit. The test suite already checks the same rules against every backend.
- Superseded planning documents (`docs/superpowers/`, `docs/context-gateway-design.md`). `docs/` replaces them.
- Dead code: an unused token-estimate alias, unused guardrail defaults, unused `content_types` and `applies_to` attributes, and the unused `since` parameter on connectors.

## [0.0.2] - 2026-11-18

Branded names are gone from the wire. These are breaking changes for 0.0.1 clients.

### Added
- `capabilities.rest_base`, so consumers can find the REST base path.
- `a2a` listed in `capabilities.bindings`.

### Changed
- The REST base path is now `/cx/v1`.
- The version field in `capabilities` and `health` is renamed.
- MCP resource addresses now use `cx://`.
- The `augment` options object is now `retrieval`.
- The request ID response header is now `X-Request-Id`.
- Conformance kit variables now start with `CX_`.
- The default token audience is now `cx`.
- Gateway route and target names now use `cx`.
- The error class is now `CXError`.

## [0.0.1] - 2026-11-18

The first release of cx, a context gateway for AI agents.

### Added

#### Bindings
- MCP over stateless Streamable HTTP at `/mcp`:
  - tools: `capabilities`, `list_spaces`, `search`, `fetch_document`, `get_related`, `graph`, `list_tables`, `query_table`, `ingest`, `delete_document`
  - documents as resources (`{scheme}://{space}/{document}`)
  - a `cited_answer` prompt
- REST API with an OpenAPI document and interactive docs.
- LLM context injection at `POST .../augment`, plus an optional `/v1/chat/completions` passthrough that adds context before forwarding to a model, streaming included.
- A2A agent card at `/.well-known/agent-card.json`, and JSON-RPC `message/send` at `/a2a`.
- Read-only SQL over CSV tables, with optional text-to-SQL.

#### Isolation and security
- Access is enforced inside every store query, before ranking. BM25 statistics and vector candidates come only from content the caller may read.
- When an agent acts for a user (the `act` claim, RFC 8693), access is the intersection of both.
- Unknown and forbidden spaces give the same answer, and unreadable documents are `not_found`.
- JWT validation by cx itself: signature, issuer, audience and expiry, against a JWKS URL or file.
- Space access by YAML grants or by Open Policy Agent, which fails closed. Document ACLs come from front-matter, connectors or ingest.
- Guardrails on every response: secret redaction, prompt-injection flags, PII redaction, and optional Presidio.
- Per-agent rate limits, in-process or shared through Valkey.
- An append-only audit log of every read and denial, optionally streamed to NATS.

#### Retrieval
- Keyword (BM25), vector and hybrid search with reciprocal-rank fusion.
- Storage backends: SQLite (default), Postgres with pgvector and an HNSW index, and Qdrant. All three pass one shared isolation contract.
- A semantic default: `embedder: auto` uses a local MiniLM model when it's installed.
- Contextual chunks, neighbour expansion (`expand`), near-duplicate removal, a per-document cap, and a freshness boost.
- Conversation-aware query rewriting for follow-up questions.
- Multilingual analyzers: `english`, `simple` (with CJK bigrams), and `snowball:<language>`.
- A knowledge graph of entities and document links. It never exposes hidden documents.
- An optional cross-encoder reranker, and exact token budgets with tiktoken.

#### Pipelines
- Ingestion: connectors (files, GitHub, Confluence with page restrictions as ACLs), parsers (Markdown, text, HTML, CSV, Docling), and chunkers (headings, whole document, code). Incremental sync, with deletions applied safely.
- Evaluation: `cx eval` runs a golden set as real principals and reports recall@k, MRR, hit@1 and any leaks. It exits non-zero on failure.
- Training: `cx train` fine-tunes the embedding model on your own knowledge and compares the result before and after.

#### Platform
- A plugin registry with 18 plug points, each selected in `cx.yaml` by built-in name or `module:Class`.
- Optional NATS events: `cx.ingest` in, `cx.audit` out. The connection never blocks startup.
- OpenTelemetry spans for every operation, and component health.
- Admin sync.
- CLI: `cx serve`, `cx reindex`, `cx eval`, `cx train`, `cx token`.

#### Tooling
- Docker image, plus per-gateway compose stacks for agentgateway, Kong and WSO2 AI Gateway, each with a smoke test.
- A black-box conformance kit for any provider.
- CI with lint, unit and contract tests, live Postgres, Qdrant, NATS and Valkey, the evaluation gate, conformance, and gateway smoke tests.

### Known limitations
- The WSO2 stack, the GitHub and Confluence connectors, and the LLM-backed plugins have been tested against stand-ins only.
- SQL tables cover CSV files in local knowledge folders, with access checked per file.
- SQLite supports a single writer. Use Postgres or Qdrant for multiple replicas.

[Unreleased]: https://github.com/context2/cx/compare/v0.0.8...HEAD
[0.0.8]: https://github.com/context2/cx/compare/v0.0.7...v0.0.8
[0.0.7]: https://github.com/context2/cx/compare/v0.0.6...v0.0.7
[0.0.6]: https://github.com/context2/cx/compare/v0.0.5...v0.0.6
[0.0.5]: https://github.com/context2/cx/compare/v0.0.4...v0.0.5
[0.0.4]: https://github.com/context2/cx/compare/v0.0.3...v0.0.4
[0.0.3]: https://github.com/context2/cx/compare/v0.0.2...v0.0.3
[0.0.2]: https://github.com/context2/cx/compare/v0.0.1...v0.0.2
[0.0.1]: https://github.com/context2/cx/releases/tag/v0.0.1
