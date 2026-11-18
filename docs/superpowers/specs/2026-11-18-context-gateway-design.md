# Minimal CXI Context Gateway — Design

> **Status (2026-11-18): superseded.** The implementation lives in `cxt2/` (package `cxt/`, not `src/cxi_gateway/`) and has grown beyond this document: pluggable stores, connectors, parsers, chunkers, guardrails, policy, vector search, pipelines, NATS events and per-gateway compose stacks. `cxt2/README.md` is the current reference.

**Date:** 2026-11-18
**Sources:** `context-interface-spec.md` (CXI 0.1.0), `context-gateway-design.md`
**Status:** Draft for review

## 1. Intent

Build the **smallest working CXI provider** (a Context Gateway) that any AI gateway can sit in front of **using only configuration**. It should show the full CXI idea end to end:

> agent → AI gateway (agentgateway / Kong / WSO2) → CXI provider → cited, permission-filtered, guardrailed, token-budgeted context

The aim is a reference implementation that is small enough to read in one sitting (target **≈600 lines of Python**, not counting tests). It proves the contract works. It is not meant to be a production RAG engine.

## 2. Goals, non-goals, anti-goals

**Goals**
- Meet **CXI Core** in full, plus the cheap parts of Standard and Extended: both bindings, `token_budget`, filters, guardrail flags, `ingest`, `delete_document`, and delegated user identity (`act`).
- Expose one operation layer through **two thin bindings**: MCP over Streamable HTTP (`cxi_*` tools) and REST at `/cxi/v1` (with OpenAPI at `/cxi/v1/openapi.json`).
- Front it with **agentgateway (primary)** and **Kong (secondary)** using config files only. WSO2 AI Gateway gets a step-by-step README.
- Keep the south-bound plugin interfaces from spec §7 as Python `Protocol`s, each with one default implementation.
- Include a conformance-style test suite covering spec §10 (isolation, token budget, error codes, injection flag).

**Non-goals**
- Vector embeddings and rerankers. v1 uses keyword search (BM25 via SQLite FTS5). The `Embedder` and `Reranker` protocols exist, but nothing implements them yet. `capabilities` honestly reports `modes: ["keyword"]`.
- Real source connectors such as Confluence or Jira. v1 ships one `files` connector (Markdown folders) plus the `ingest` push API.
- Admin UI, evaluation pipeline, caching, and distributed workers.
- Model routing or LLM traffic. That stays the AI gateway's job.

**Anti-goals (this would count as failure even if it runs)**
- Any per-gateway custom code (Lua, plugins, filters). If adapting a gateway needs code, the design is wrong.
- Authorisation that relies on the gateway. The provider must validate the JWT itself (spec §6.1).
- Any unauthorised chunk that affects ranking or the result count. ACL filtering happens inside the store query (spec §4.3, §7).
- A framework-heavy codebase that hides the contract, such as LangChain or LlamaIndex.

## 3. Lessons from Agent Substrate and Google AX

- **Agent Substrate** (GKE / Solo.io kagent) runs agents as suspendable actors on pre-warmed workers. **AX (Agent eXecutor)** treats MCP servers as discoverable, sandboxed actors and keeps a durable event log.
- **Implications:**
  1. The serving path is **stateless**. MCP runs in `stateless_http` mode with no session affinity, so an agent that gets suspended and resumed, or a call that AX replays, just works.
  2. All state lives in **one SQLite file** on a mounted volume. A pre-warmed worker or sidecar starts in milliseconds.
  3. Every request gets a `request_id`, and an **append-only JSONL audit log** is written. This matches AX's event-log mindset and meets spec §6.3.
  4. There is **one container and one port** (`:8080`), serving `/mcp` and `/cxi/v1`. It runs equally well as a sidecar, a Substrate worker, or a standalone service.

## 4. Architecture

```
Agent ──JWT──▶ agentgateway / Kong / WSO2 ──(forward Authorization)──▶ CXI provider :8080
                                                                        ├─ /mcp        (FastMCP, stateless)
                                                                        └─ /cxi/v1/*   (FastAPI)
                                                                               │
                                                                         ops.py (one impl of each operation)
                                                                               │
                                                     auth ─ store(SQLite FTS5) ─ guardrails ─ budget ─ audit
```

### 4.1 Tech choices (the builder's call, chosen for minimal code)

| Concern | Choice | Why |
|---|---|---|
| Language | Python 3.12, `uv` | Matches spec §11 |
| REST | FastAPI | OpenAPI for free; set `openapi_url="/cxi/v1/openapi.json"` |
| MCP | `mcp` SDK `FastMCP`, `stateless_http=True`, mounted at `/mcp` | Official SDK, Streamable HTTP |
| Store | stdlib `sqlite3` + FTS5 `bm25()` | No server; real keyword ranking; ACLs filtered in SQL |
| JWT | `PyJWT[crypto]` with `PyJWKClient` (JWKS URL) or a local JWKS file | Validates signature, `iss`, `aud`, and `exp` |
| Config | `cxi.yaml` via `pyyaml` | Shape follows spec §7.1 |
| Tokens | `len(text) // 4` estimate | No tokenizer dependency; the estimator is a single function so it can be swapped |
| Tests | `pytest` + FastAPI `TestClient` + the MCP client over HTTP | |

### 4.2 Source layout

```
cxt2/
├── pyproject.toml
├── cxi.yaml                     # spaces, policy, identity, guardrails
├── Dockerfile
├── docker-compose.yaml          # provider + agentgateway (+ kong profile)
├── src/cxi_gateway/
│   ├── models.py     # dataclasses (SourceDocument, Chunk, Principal) + plugin Protocols (§7) + CXIError
│   ├── config.py     # load cxi.yaml
│   ├── auth.py       # JWT → Principal (agent, optional user via `act`, groups)
│   ├── store.py      # SqliteStore: upsert/delete/search/get with space + ACL filtering in SQL
│   ├── pipeline.py   # files connector, markdown parser, heading chunker, guardrails, ingest()
│   ├── ops.py        # capabilities, list_spaces, search, fetch_document, get_related, ingest, delete, health
│   └── app.py        # FastAPI REST binding + FastMCP binding + error mapping; `main()`
├── data/spaces/<space_id>/*.md  # sample corpus (including a seeded prompt-injection doc)
├── gateways/
│   ├── agentgateway/config.yaml # MCP target → provider, JWT auth, header passthrough
│   ├── kong/kong.yaml           # decK declarative: service + route /cxi/v1
│   └── wso2/README.md           # register MCP proxy / REST API steps
├── scripts/dev_token.py         # dev RSA key + JWKS + mint tokens for test principals
└── tests/                       # conformance tests (spec §10)
```

## 5. Behaviour

### 5.1 Identity and authorisation (spec §6)
- Every request needs `Authorization: Bearer <JWT>`. A missing or invalid token returns `unauthenticated` (401).
- `Principal` = `{agent: sub, user: act.sub | on_behalf_of | None, groups: groups ∪ roles}`.
- **Space policy** in `cxi.yaml` maps each space to the principals allowed to read it, for example `read: ["agent:sre-bot", "group:sre-team", "*"]`.
- **Document ACL** is a `read` list on each chunk. `"*"` means anyone who can see the space.
- **Delegation:** when a user is present, a chunk is returned only if **both** the agent principal set and the user principal set pass both the space policy and the chunk ACL (the intersection rule).
- The store receives the *allowed spaces* and the *principal strings*, and filters inside the SQL before `ORDER BY bm25 LIMIT k`.
- An unknown or unauthorised `document_id` or `chunk_id` returns `not_found`. A space named explicitly that the principal can't read returns `forbidden`.

### 5.2 Search pipeline
1. Validate the request. Unknown filter keys or a bad `mode` return `invalid_request`. Allowed filters: `source` (list), `updated_after` (ISO time).
2. Resolve the spaces: the requested spaces must be allowed, and if none are given, use all allowed spaces.
3. Run FTS5 search with space, ACL, and filter clauses. Set `top_k = min(req or 10, max_top_k=50)`.
4. Normalise scores to the 0–1 range (`-bm25` divided by the top score in the response).
5. Apply guardrails to each chunk: `secrets-redaction` (regex replaces AWS keys, private keys, bearer tokens, and `api_key=` values, and sets the `secret_redacted` flag) and `prompt-injection-scan` (a regex list that sets `possible_prompt_injection` and never drops content).
6. Apply the token budget greedily in rank order. The last chunk gets truncated to fit, and nothing is returned past the budget. Report `usage.tokens_returned`.
7. Write an audit line: `{ts, request_id, agent, user, op, spaces, document_ids}`.

### 5.3 Ingestion
- **Files connector:** at startup, and again through `python -m cxi_gateway.app reindex`, each `data/spaces/<space_id>/*.md` file is loaded. Front-matter (optional YAML) supplies `title`, `acl`, `source_url`, and `last_updated`. The `content_hash` is checked so unchanged files are skipped.
- **Markdown parser + heading chunker:** split on `#` headings, prepend the `heading_path` to the chunk text, cap chunks at about 1,600 characters, and keep a small overlap.
- **`ingest` op:** this uses the same parser, chunker, and guardrails path (spec §4.6). Push content is stored in the same SQLite file.

### 5.4 Bindings
- **REST:** the routes are exactly as listed in spec §5.2. Errors use `{"error":{code,message,request_id}}` with the status codes from spec §5.3.
- **MCP:** tools `cxi_capabilities`, `cxi_list_spaces`, `cxi_search`, `cxi_fetch_document`, `cxi_get_related`, `cxi_ingest`, and `cxi_delete_document`. Descriptions are written for agents. The bearer token is read from the HTTP request inside the tool (through the request context). Errors come back as tool errors carrying the same JSON body.

### 5.5 Gateways (config only)
- **agentgateway:** one MCP target `cxi` pointing at `http://provider:8080/mcp`, with JWT validation at the edge (coarse "can reach" check) and the `Authorization` header passed through. The provider validates the token again.
- **Kong (OSS):** a decK file with service `cxi` → `http://provider:8080`, route `/cxi/v1`, optional `rate-limiting` plugin, and the Authorization header forwarded by default.
- **WSO2 AI Gateway:** a README with the steps to register `/mcp` as an MCP Proxy, or to import `/cxi/v1/openapi.json` as a REST API, while forwarding the JWT.

## 6. Conformance tests (spec §10)
- Schema checks for every operation's response shape.
- **Isolation:** agent A never sees space B, `list_spaces` hides B, a document ACL hides a document inside a visible space, and delegated user intersection works.
- **Token budget:** the sum of estimated tokens is ≤ the budget, and truncation happens.
- **Errors:** 401 with no token, 401 with a bad audience, 400 for an unknown filter, 403 for an explicitly requested forbidden space, and 404 for an unauthorised document.
- **Guardrails:** the seeded injection doc is flagged and a seeded secret is redacted.
- **MCP:** `list_tools` shows the `cxi_*` tools, and `cxi_search` over Streamable HTTP returns the same results as REST.

## 7. Decided by me (Claude), open to change
- Python over Go or Ballerina, because the spec names Python and it needs the least code.
- Keyword-only search in v1 (FTS5) and no embeddings. Hybrid search is the next step behind the existing `Embedder` protocol (e.g. `sqlite-vec`).
- agentgateway as the primary demo gateway, because its MCP target and passthrough are pure config. Kong second.
- A single process and a single SQLite file. Separate ingestion workers are deferred.
- Token estimate of `chars / 4`.

## 8. Left to the builder
- Exact regex lists for the guardrails, the sample corpus content, and logging format details.
- The exact agentgateway and Kong config syntax for the versions in use (check against current docs while building).
