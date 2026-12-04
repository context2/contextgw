---
title: Concepts
---

## Terms

| Term | Meaning |
|---|---|
| Consumer | Any client of the provider: an agent, an AI gateway or an API gateway. |
| Provider | A service that implements CXI. `cx` is one. |
| Knowledge space | An isolated, named collection of indexed knowledge. The unit of isolation. |
| Document | One item from a source: a page, file, ticket, thread, record or table. |
| Chunk | A retrievable fragment of a document, with metadata. |
| Principal | The identity a request is evaluated against: an agent, and optionally the user it acts for. |
| Grant | A string in an access list: `agent:<name>`, `user:<name>`, `group:<name>`, `role:<name>` or `*`. |
| Connector | A plug-in that pulls documents from a source system. |
| Guardrail | A step that redacts or flags text before it is returned. |
| Flag | A marker on a result, such as `secret_redacted` or `possible_prompt_injection`. |
| Token budget | The maximum number of tokens of content a response may return. |
| Memory | A short fact an agent keeps about the user it acts for. |

## Knowledge spaces

A space is declared in `cx.yaml` (or created in the console) with its access grants and its sources:

```yaml
spaces:
  engineering:
    name: Engineering
    description: Service guides, architecture and incident reviews
    read: [group:engineering, agent:dev-assistant]   # who may enter the space
    write: [group:engineering]                       # who may ingest or delete
    path: examples/knowledge/engineering             # a folder source
    chunker: headings                                # headings | whole | code
    connectors: []                                   # further sources
```

Optional per-space settings are `guardrails`, `guardrails_off` and `trust` (see [Guardrails](guardrails.md)). See [Spaces](../userguide/spaces.md) and [Connectors](../userguide/connectors.md).

## Documents and chunks

A **document** has an id, a title, a source URL, a last-updated time and a read access list. In a folder source, the id is the relative path without its extension. Markdown and text files may carry front matter:

```yaml
---
title: Security incident review
source_url: https://docs.example.com/engineering/incident
last_updated: "2026-11-03T12:00:00Z"
acl:
  read: [group:security]
---
```

Front-matter `entities` and `related` feed the knowledge graph.

A **chunker** splits each document, per space:

| Chunker | Unit | Default maximum size | Suits |
|---|---|---|---|
| `headings` | one chunk per heading section | 1600 characters, overlap 200 | Docs, wikis, runbooks |
| `whole` | the whole document | 8000 characters, overlap 400 | Tickets and threads |
| `code` | one chunk per top-level definition | 2400 characters, no overlap | Source code |

Long units split at paragraph, sentence and word boundaries. Each chunk starts with its heading path, and chunk ids stay stable across re-indexing and versions.

:::note
A space's `path` folder picks up `.md`, `.txt`, `.html` and `.csv` files by default. The GitHub connector picks up `.md`, `.txt` and `.html`. See [Documents](../userguide/documents.md) for other file types.
:::

## Pushed documents

Besides syncing, a caller with write access can push a document with `ingest` and remove one with `delete_document`. Pushed content is Markdown or plain text, and goes through the same pipeline as connector content. See [Documents](../userguide/documents.md).

## Structured tables

CSV files in a space's `path` folder are indexed as searchable row groups, and are also available as read-only SQL tables to callers who may read the document. Queries allow `SELECT` only, are aborted after 2 seconds, and return 200 rows by default (1000 at most). `ask_table` writes the SQL with the LLM upstream. See [Tables](../userguide/tables.md).

## Knowledge graph

Entities (from front matter, or found by the `llm` extractor) and links between documents (Markdown and `[[wiki]]` links) form a graph. `graph` returns the caller's map: spaces hold documents, and documents hold sections with their chunk id and size. `get_related` follows the links. Documents the caller cannot read never appear, and neither do links to them.

## Space versions

With versioning on (`versions.keep`, 5 by default), every sync that changes a space builds the next version (`v1`, `v2`, and so on).

```mermaid
flowchart LR
    A[Active v3] -->|sync with changes| B[Build v4<br/>copy-on-write]
    B -->|every connector succeeded| C[Activate v4]
    B -->|a connector failed| D[Discard v4<br/>keep serving v3]
    C -->|rollback to v3| E[Serve v3, space pinned]
    E -->|resume| A
```

- Readers never see a half-built version. A sync that changes nothing creates no version.
- A version shares unchanged content with the one before it, so only changed documents take new space.
- **Rollback** serves an earlier version at once and pins the space. Syncs skip it until you resume.
- **Snapshots** freeze the current content under a label. Labelled versions are never pruned.
- `ingest`, `delete_document` and NATS changes modify the active version in place.
- Other replicas pick up a rollback within about five seconds.
- Memories are not versioned. `versions.keep: 0` turns versioning off.

See [Versions](../userguide/versions.md).

## Memory

Agents keep what users tell them across conversations.

| Operation | Effect |
|---|---|
| `remember` | Takes chat messages (only the user's turns count) or one statement |
| `recall` | Returns the most relevant memories for a query, or lists them newest first without one |
| `forget` | Deletes one memory by id, or all of the caller's memories |

- A memory belongs to the exact agent and user pair in the token. Another user, another agent acting for the same user, or the agent acting alone sees nothing.
- `memory_scope: user` shares a user's memories across all agents acting for that user.
- Memories never appear in knowledge operations such as `search`, `list_spaces`, `graph` or `fetch_document`.
- The `verbatim` plug-in keeps statements as said and replaces near-duplicates. The `llm` plug-in extracts facts and adds, updates or deletes memories.
- Recall ranks by relevance, recency and importance. `llm` rates importance from 0 to 1; `verbatim` uses 0.5.
- `memory_ttl_days` forgets memories not updated for that long.

See [Memory](../userguide/memory.md).

## Audit record

Operations that read or change data write one JSON line to `storage.audit`: time, request id, agent, user, operation, spaces, document ids, policy decisions, guardrail flags, any error code, and trace ids. Denied calls are recorded too. Content, queries and tokens are never logged. `capabilities`, `usage` and `health` are not audited, and a request refused at authentication never reaches the audit log. See [Observability](../administrator/observability.md).
