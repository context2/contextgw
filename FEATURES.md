# Context Gateway features

Context Gateway (`cx`) is an open-source context gateway for AI agents. Agents ask it for knowledge, and it answers with passages that are cited, filtered to what the caller may read, guardrailed, and sized to a token budget. It also remembers what users tell their agents. It runs behind any AI gateway, or on its own.

This page lists what it can do and what you can build with it. For setup and configuration, see the [README](README.md) and the [reference](docs/reference.md).

- [Features](#features)
- [Use cases](#use-cases)
- [When it is not the right tool](#when-it-is-not-the-right-tool)

---

## Features

### Access control and identity

- **Isolation before ranking.** Every store query is limited to what the caller may read *before* anything is scored. Hidden documents can't change results, their order, or their scores.
- **Knowledge spaces.** Content is grouped into spaces, each with its own read and write grants: `agent:<sub>`, `user:<sub>`, `group:<name>` or `*`.
- **Document ACLs.** A document can narrow access further, through front-matter or the source system's own permissions. For example, Confluence page restrictions become the document's ACL automatically.
- **Delegated identity.** When an agent acts for a user (the RFC 8693 `act` claim), it sees only what *both* of them may read.
- **Token validation by the provider.** Signature, issuer, audience and expiry are checked against your identity provider's keys (JWKS), even behind a gateway.
- **Pluggable policy.** Use grants in YAML, or Open Policy Agent, which fails closed.
- **Indistinguishable denials.** Unknown and forbidden spaces get the same answer. Unreadable documents are `not_found`.

### Retrieval

- **Keyword, vector and hybrid search.** BM25 and embeddings, merged with reciprocal-rank fusion.
- **Semantic by default.** A small local embedding model (MiniLM) loads when installed. No external service is needed.
- **Contextual chunks.** Each chunk is indexed with its document's title and opening lines, optionally written by an LLM.
- **Semantic splitting.** Long sections split at paragraph, sentence and word boundaries.
- **Neighbour expansion.** Each hit can return with its surrounding chunks.
- **De-duplication and diversity.** Near-duplicates are dropped, results per document can be capped, and maximal marginal relevance (`diversity`) trades score for novelty.
- **Freshness.** Recent content gets a gentle boost.
- **Follow-up questions.** "And how do I undo it?" is resolved from earlier turns.
- **Reranking.** An optional cross-encoder.
- **Highlights.** Each result lists the character spans of the words that matched.
- **Token budgets.** Exact limits on returned content, using tiktoken or a fast estimate.
- **Multilingual analyzers.** English, simple, Snowball stemmers, and CJK bigrams.
- **Knowledge graph.** Entities and links between documents, never exposing hidden ones. `get_related` follows them.
- **Document summaries.** An optional LLM-written overview chunk per long document, so broad questions find it.
- **Structured data.** CSV files become read-only SQL tables under the same ACLs, with optional text-to-SQL.

### Memory

- **Long-term memory, mem0-style.** Agents remember facts and preferences that users state: `remember`, `recall`, `forget`.
- **Owned by one agent and user pair.** Another user, another agent, or the agent acting alone sees nothing. Opt in to share a user's memories across all of their agents.
- **Smart updates.** A repeated statement updates the existing memory. The `llm` mode extracts facts and adds, updates or deletes memories.
- **Ranked recall.** Memories rank by relevance, recency and importance.
- **Expiry.** Memories can be forgotten after a set number of days.
- **Automatic recall in LLM calls.** `augment` and the chat passthrough add the caller's relevant memories in their own block.

### Safety and audit

- **Content is untrusted data.** Context is fenced as reference material, never as instructions.
- **Guardrails.** Secrets are redacted, prompt injections are flagged, and PII can be redacted (by pattern, or with Microsoft Presidio).
- **Audit log.** Every read and every denial is recorded with the agent, user, operation, spaces and documents. It can also stream to NATS.

### Ways in

- **MCP** over Streamable HTTP: tools, document resources (`cx://space/document`) and a `cited_answer` prompt.
- **REST** at `/cx/v1`, with OpenAPI.
- **LLM context injection** (`/cx/v1/augment`): send a chat request and get it back with cited context added.
- **Chat-completions passthrough** (`/v1/chat/completions`): point any gateway's LLM route here. Context is added, then the request goes to your model, streaming included.
- **A2A** agent card and JSON-RPC for agent-to-agent delegation.
- **NATS events**: push changes in on `cx.ingest`, and receive audit records on `cx.audit`.

### Ingestion

- **Connectors**: local files, GitHub, Confluence, and any JSON API (configured with JSONPath).
- **Parsers**: Markdown, plain text, HTML, CSV, plus PDF and Office documents through Docling.
- **Chunkers** per space: by heading (docs and runbooks), whole document (tickets and threads), or by definition (code).
- **Incremental sync.** Unchanged documents are skipped, and deletions apply only when every connector of a source succeeded.
- **Push ingestion** through the API or NATS, using the same pipeline.
- **Signed webhooks.** A source system can trigger an instant re-sync of a space.

### Operations

- **Admin API**: sync status per space, memory counts per owner, a filterable audit log, and forced re-indexing.
- **Rate limits and token quotas** per agent, in-process or shared across replicas through Valkey or Redis.
- **A permission-safe result cache**, keyed by the request and the caller's grants.
- **Health endpoint** with each component's state.
- **OpenTelemetry** spans for every operation.
- **Storage backends**: SQLite (no setup), Postgres with pgvector, or Qdrant. All three pass the same isolation contract.
- **Every component is a plug point**, selected in `cx.yaml` by name or by any importable `module:Class`.

### Versioned spaces

- **Every changing sync is a version.** A sync builds the next version of a space and switches to it only if every source succeeded, so a broken connector never serves half an update.
- **Instant rollback.** Serve any kept version again in one call (`cx rollback engineering --to v3`, or the admin API). The space is pinned until you resume syncing.
- **Snapshots.** Freeze the current content under a label before a risky change. Labelled versions are never pruned.
- **Bounded history.** Keep the last *n* versions per space (5 by default), or turn versioning off.

### Quality

- **Evaluation** (`cx eval`): recall@k, MRR and hit@1 over a golden set, run as real users, so it also proves nothing leaked. It exits non-zero on failure, so it can gate CI.
- **Fine-tuning** (`cx train`): trains the embedding model on your own knowledge, then compares the result before and after.

### Standards

- **Open standards on every binding:** MCP (with its authorization rules), OpenAPI 3.1, A2A over JSON-RPC 2.0, RFC 9457 problem details, OAuth 2.0 bearer challenges and RFC 9728 resource metadata, OpenID Connect Discovery, `Retry-After`, W3C Trace Context, CloudEvents and Standard Webhooks.
- **Conformance kit** (`cx conformance`): checks any context provider over HTTP for discovery, schemas, errors, auth challenges, token budgets and isolation.

---

## Use cases

### 1. An engineering assistant that respects team boundaries

**Situation.** Engineers ask an assistant about deployments, incidents and architecture. The security team's incident reviews must stay with the security team.

**How.** One space per team, synced from GitHub and Confluence. Confluence page restrictions carry over automatically. The assistant calls `search` over MCP with each engineer's delegated token, so it sees only what both the assistant and that engineer may read.

**Why cx.** Isolation happens before ranking. A restricted incident review can't influence search results, even indirectly.

### 2. A customer-support copilot over policies and past tickets

**Situation.** Support agents need answers from policy documents and resolved tickets, without exposing internal-only notes.

**How.** Policies go in one space and tickets in another (with the `whole` chunker). Internal notes carry a document ACL limited to `group:support-leads`. The copilot calls `augment`, gets a cited answer context, and remembers each customer-facing agent's preferences with memory.

**Why cx.** Citations (`[n]` with source links) let agents verify answers. Guardrails redact secrets that slip into ticket text.

### 3. Adding company knowledge to any LLM through your existing gateway

**Situation.** You already route LLM traffic through Kong, agentgateway or the WSO2 AI Gateway, and you want every chat request to carry relevant internal context.

**How.** Point the gateway's LLM route at `/v1/chat/completions` (or call `/cx/v1/augment` from a request callout). cx adds permission-filtered context and forwards the request to your model.

**Why cx.** It needs configuration only, with no application changes. Every client of the gateway benefits.

### 4. A personal assistant that remembers each user

**Situation.** An internal assistant should remember that a user prefers Postgres, works in Lisbon, or owns the billing service, without other users ever seeing it.

**How.** Agents call `remember` (or set `retrieval.remember: true` on `augment`). Recall happens automatically on later requests. Set `memory_scope: user` so the user's other assistants share the same memories, and set `memory_ttl_days` so stale facts fade.

**Why cx.** Memory is isolated per agent and user by the token itself, never by a `user_id` that a client could forge.

### 5. A regulated or air-gapped deployment

**Situation.** A bank, hospital or government team needs retrieval for agents, but data can't leave the network.

**How.** Run the Docker image with SQLite or Postgres, the local embedding model, and no external LLM. Use OPA for policy, Presidio for PII redaction, and stream the audit log to your SIEM over NATS.

**Why cx.** Everything works offline, every read and denial is audited, and the code is small enough to review in full.

### 6. A multi-agent platform with per-agent budgets

**Situation.** Dozens of agents share one knowledge layer. One runaway agent shouldn't exhaust the budget or the database.

**How.** Set per-agent rate limits and daily token quotas, shared across replicas through Valkey. Turn on the result cache for agents that repeat questions. Watch usage and the audit log through the admin API.

**Why cx.** Quotas count the tokens actually returned. The cache never shares results between callers with different grants.

### 7. Agent-to-agent delegation

**Situation.** A planning agent needs facts from internal knowledge, but shouldn't hold search logic or credentials for every source.

**How.** The planner delegates questions over A2A (`message/send`). cx answers with cited text plus structured results.

**Why cx.** One trusted service holds the source connections and enforces access for every agent.

### 8. Questions over spreadsheets and exports

**Situation.** Release logs, budgets and inventories live in CSV files. People ask "how many releases in Q3?", which needs exact numbers.

**How.** Drop CSVs into a space. Agents call `list_tables` and `query_table` (read-only SQL), or `ask_table` for text-to-SQL.

**Why cx.** Tables follow the same ACLs as documents, and SQL is `SELECT`-only, time-limited and capped in rows.

### 9. Keeping knowledge fresh the moment it changes

**Situation.** A runbook is fixed during an incident, and agents must use the new version immediately.

**How.** Point a GitHub or Confluence webhook at `/cx/v1/hooks/{space_id}`, signed with the shared secret. Other systems can push changes over NATS or the ingest API.

**Why cx.** The space re-syncs at once, without waiting for the background interval.

### 10. Measuring and improving retrieval quality

**Situation.** You change chunking, models or rerankers, and you need proof that answers got better and nothing leaked.

**How.** Keep a golden set of questions, each run as a real user with the documents they must and must not see. Run `cx eval` in CI, and use `cx train` to fine-tune embeddings on your own vocabulary.

**Why cx.** Quality and isolation are tested together, so a regression in either fails the build.

### 11. A standard context layer for a gateway vendor

**Situation.** You build an AI gateway and want to offer "context" without building retrieval yourself.

**How.** Front cx with your gateway through MCP or REST (OpenAPI 3.1), and forward the caller's token.

**Why cx.** Everything on the wire is an open standard, and `cx conformance` checks any provider, so cx can be swapped later.

### 12. Knowledge from internal APIs

**Situation.** Knowledge lives in Notion, Jira or a home-grown service that has no dedicated connector.

**How.** Configure the `json` connector with the API URL, a JSONPath to the records, and the field mapping for id, title, content and URL.

**Why cx.** It needs configuration only, and the content goes through the same pipeline, permissions and guardrails as everything else.

---

### 13. Rolling back a bad knowledge update

**Situation.** A connector pulls a bulk edit that rewrote half the runbooks, and agents start giving wrong rollback steps.

**How.** Run `cx versions engineering` to see the versions, then `cx rollback engineering --to v12`. Agents get the earlier content at once. Fix the source, then `cx resume engineering`. Before planned migrations, `cx snapshot engineering --label before-migration` keeps a version that is never pruned.

**Why cx.** Versions are complete and share unchanged content (copy-on-write), so keeping history costs little. A version is built and switched to only when a sync fully succeeded.

## When it is not the right tool

- **Public, single-audience content** with no permissions to enforce. A plain vector database or a hosted search API is simpler.
- **Very large corpora with many writers on SQLite.** Use Postgres or Qdrant, and load-test first.
- **Teams that need dozens of ready-made connectors today.** Coverage is files, GitHub, Confluence and generic JSON.
- **A finished end-user UI.** The admin API exists, but the web interface is not built yet.

Context Gateway is at an early version (0.0.x). APIs and configuration may change before 1.0.
