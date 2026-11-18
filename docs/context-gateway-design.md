# Context Gateway — Design Document

**Status:** Draft
**Author:** Thevindu
**Last updated:** November 2026

---

## 1. Summary

The Context Gateway is a central service that pulls knowledge from many internal systems into one place, processes it into isolated, searchable knowledge spaces, and serves the most relevant context to AI agents on demand.

It follows the same pattern as an AI/agent gateway such as agentgateway, but with a different purpose:

| | Agent / AI gateway | Context Gateway |
|---|---|---|
| Traffic it governs | LLM calls, MCP tool calls, A2A | Knowledge retrieval for agents |
| Core job | Route, secure, rate-limit model and tool traffic | Ingest, chunk, embed, isolate, and serve context |
| Policy unit | Agent identity → allowed models and tools | Agent identity → allowed knowledge spaces and documents |

> **Terminology note:** The knowledge base is *ingested and indexed*, not *trained*. No model weights change. Documents are parsed, chunked, embedded, and stored. Model fine-tuning (for example, of the embedding or reranker model) is an optional later optimisation.

---

## 2. Goals and non-goals

### Goals

- Ingest knowledge from multiple source systems into a single platform.
- Keep knowledge isolated per team, tenant, or agent, with source permissions preserved.
- Use chunking and embedding strategies suited to each source type.
- Serve context to agents through a standard interface (MCP and REST).
- Enforce authorization, guardrails, and audit on every retrieval.
- Measure retrieval quality per knowledge space.

### Non-goals (initial phases)

- Training or fine-tuning foundation models.
- Building an AI / LLM gateway. Model routing, model access, LLM rate limiting, and tool-call governance are out of scope. Agents keep using their existing model access and call the Context Gateway only to retrieve context.
- Replacing the source systems as systems of record.

---

## 3. Architecture overview

```mermaid
flowchart TD
    S[Source systems<br/>Confluence, GitHub, Jira, Slack, DBs, docs] --> C[Connectors<br/>incremental sync + ACL capture]
    C --> P[Parse<br/>Docling, OCR]
    P --> K[Chunk<br/>per source type]
    K --> E[Embed + index<br/>vector + BM25]
    E --> KS

    subgraph KS[Isolated knowledge spaces]
        A[Team A space]
        B[Team B space]
        SH[Shared space]
    end

    KS --> G[Context gateway<br/>AuthZ, hybrid search, rerank, token budget, guardrails]
    G --> AG[Agents via MCP / REST]
```

The system has two planes:

- **Ingestion plane (write path):** connectors → parsing → chunking → embedding → indexing into knowledge spaces.
- **Serving plane (read path):** the gateway authenticates the agent, retrieves from permitted spaces, assembles context, and returns it with citations.

---

## 4. Ingestion plane

### 4.1 Connectors

Each connector is responsible for:

- **Incremental sync:** detect changes using source change feeds, `updated_at` timestamps, or content hashes. Only re-process changed documents.
- **Deletion handling:** remove chunks when the source document is deleted or access is revoked.
- **ACL capture:** record who can read each document in the source system (users, groups, projects) and store it as chunk metadata.
- **Scheduling:** configurable sync interval per source; webhooks where the source supports them.

Initial target sources (to be confirmed): Confluence, GitHub, Jira, Slack, Google Drive, internal databases, and uploaded files.

### 4.2 Parsing

- Convert all inputs to a normalised structured format (text plus structure: headings, tables, lists, code blocks).
- Use a layout-aware parser such as Docling or Unstructured for PDFs, Office files, and scanned documents (with OCR).
- Preserve tables as tables (Markdown or HTML), not flattened text.

### 4.3 Chunking strategy

Chunking is applied per source type rather than one global chunk size.

| Source type | Chunking approach | Notes |
|---|---|---|
| Docs / wiki pages | By heading section, with a size cap and small overlap | Prepend the heading path (e.g. `Page > Section > Subsection`) to each chunk |
| Source code | By syntax tree: function, class, or module | Include file path and signature |
| Tickets (Jira) | Whole ticket plus comments as one unit; split only if very long | Keep status, assignee, and labels as metadata |
| Chat threads (Slack) | Whole thread as one unit | Drop noise (reactions, joins) |
| Database tables | Row groups with the table schema attached | Consider text-to-SQL instead of embedding for large structured data |
| Runbooks / SOPs | By step or section | Keep step order in metadata |

Every chunk stores this metadata:

- `space_id`, `source`, `source_url`, `document_id`
- `title`, `heading_path`
- `owner`, `last_updated`
- `acl` (allowed principals)
- `content_hash`

### 4.4 Embedding and indexing

- **Hybrid index:** a dense vector index plus a keyword (BM25) index. Keyword search is essential for exact terms such as error codes, hostnames, ticket IDs, and config keys.
- **Embedding model:** configurable per deployment; a model version is stored with each vector so re-embedding can be done safely when the model changes.
- **Storage options:**
  - *Phase 1:* PostgreSQL with pgvector, plus Postgres full-text search. Simple to operate.
  - *At scale:* Qdrant, Weaviate, or OpenSearch with native multi-tenancy.

---

## 5. Isolation model

Isolation is enforced in two layers.

### 5.1 Knowledge spaces

- A **knowledge space** is a named, isolated collection (for example per team, per tenant, or per product).
- Each space maps to its own collection or tenant partition in the vector store.
- A **shared space** holds organisation-wide knowledge readable by many agents.

### 5.2 Document-level permissions

- ACLs captured at ingestion are stored on each chunk.
- At query time, results are filtered by the requesting principal's permissions **before** they are returned or ranked into the final context.
- Revoked access in a source system must propagate on the next sync.

### 5.3 Agent identity mapping

- Each agent authenticates to the gateway (OAuth2 client credentials, JWT, or mTLS).
- Policy maps agent identity → allowed knowledge spaces → optional filters (e.g. only `status=published`).
- Where an agent acts on behalf of a user, the gateway can apply the *user's* permissions in addition to the agent's.

---

## 6. Serving plane (the gateway)

### 6.1 Request pipeline

For every retrieval request:

1. **Authenticate** the agent (and the end user, if delegated).
2. **Authorise** which spaces and documents are in scope.
3. **Retrieve** using hybrid search (vector + BM25) within allowed scope.
4. **Rerank** candidates with a cross-encoder reranker.
5. **Deduplicate** near-identical chunks.
6. **Assemble** context to fit the agent's token budget, keeping the highest-value chunks and expanding neighbours when useful.
7. **Guardrail** the output (see section 7).
8. **Return** context with citations (source URL, title, last updated).
9. **Audit-log** the request and the documents returned.

### 6.2 Interfaces

**MCP tools exposed to agents:**

| Tool | Purpose |
|---|---|
| `search` | Query one or more permitted spaces; returns ranked chunks with citations |
| `fetch_document` | Return a full document (or a section) by ID |
| `list_spaces` | List the knowledge spaces this agent can read |
| `get_related` | Return chunks related to a given chunk or document |

**REST API:** the same operations for non-MCP clients, plus admin endpoints for managing spaces, connectors, and policies.

### 6.3 Performance

- Cache frequent queries and embeddings of common queries.
- Set latency targets per request type (to be defined; e.g. p95 for `search`).
- Rate-limit per agent to protect the vector store.

---

## 7. Guardrails and security

- **Prompt-injection scanning on retrieved content:** documents, tickets, and chat threads can contain malicious instructions. Scan or flag suspicious content before returning it to agents.
- **PII and secrets redaction:** redact personal data and credentials (API keys, tokens, private keys) on the way out, and optionally at ingestion.
- **Audit logging:** record which agent (and user) retrieved which documents, when, and why (query).
- **Encryption:** at rest in storage and in transit between all components.
- **Least privilege for connectors:** read-only service accounts scoped to required data.

---

## 8. Evaluation and quality

- Maintain a **golden set** of real question → expected-source pairs per knowledge space.
- Track retrieval metrics: recall@k, MRR, context precision.
- Track answer-level metrics where an LLM is downstream: faithfulness and answer relevance.
- Run evaluations on every change to chunking, embedding model, or reranker, and compare before vs after.
- Monitor in production: empty-result rate, low-score rate, latency, and agent feedback.

---

## 9. Build vs assemble

Several open-source projects already cover much of the ingestion and retrieval layer:

| Project | Strengths | Licence |
|---|---|---|
| Onyx | Many connectors, hybrid search, reranking, permission-aware retrieval, MCP server | MIT |
| RAGFlow | Strong document parsing, template-based chunking, hybrid search, multi-tenant UI, MCP server | Apache 2.0 |
| LlamaIndex / Haystack | Frameworks for assembling custom pipelines | MIT / Apache 2.0 |
| Docling | Layout-aware document parsing | MIT |
| Qdrant / pgvector | Vector storage with multi-tenancy options | Apache 2.0 / PostgreSQL |

**Recommended approach:** use Onyx or RAGFlow as the ingestion and retrieval engine, and build the thin gateway layer on top. That layer is the genuinely new part:

- Agent identity and space-level authorisation
- Token-budgeted context assembly
- Guardrails on retrieved content
- Audit logging
- MCP interface designed for agents

The Context Gateway is a standalone service with its own policy layer for knowledge access. It does not depend on, or include, an AI gateway.

---

## 10. Phased roadmap

| Phase | Scope |
|---|---|
| **1 — Prototype** | 2–3 sources, pgvector + full-text, one shared space, basic `search` MCP tool, golden set for one space |
| **2 — Isolation** | Multiple knowledge spaces, ACL capture and filtering, agent authentication and policy |
| **3 — Quality** | Per-source chunking, reranking, token-budget assembly, evaluation pipeline |
| **4 — Hardening** | Guardrails, audit logging, caching, rate limiting, observability |
| **5 — Scale** | Dedicated vector store, more connectors, optional embedding/reranker fine-tuning |

---

## 11. Open questions

- Which source systems are in scope for Phase 1?
- What is the isolation unit: team, tenant, product, or agent?
- Should the gateway enforce end-user permissions, agent permissions, or both?
- Which embedding and reranker models are approved for internal data (self-hosted vs API)?
- Build on an existing RAG engine (Onyx / RAGFlow) or assemble from frameworks?
