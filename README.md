# Context Gateway

[![Version](https://img.shields.io/badge/version-0.0.7-blue)](CHANGELOG.md)
[![CXI](https://img.shields.io/badge/CXI-0.3.0-6f42c1)](CXI.md)
[![Python](https://img.shields.io/badge/python-3.11%2B-3776ab)](pyproject.toml)
[![MCP](https://img.shields.io/badge/MCP-streamable%20HTTP-black)](docs/reference.md#every-way-in)
[![License](https://img.shields.io/badge/license-Apache%202.0-green)](pyproject.toml)

----

Context Gateway (`cx`) is an open-source **context gateway for AI agents**. Agents ask it for knowledge. It answers with passages that are cited, filtered to what the caller may read, guardrailed, and sized to a token budget. It sits behind any AI gateway (agentgateway, Kong, WSO2 AI Gateway, or none), and connecting one takes configuration only.

Context Gateway follows the **Context Interface (CXI) 0.3**, a vendor-neutral contract for serving context to agents, specified in [CXI.md](CXI.md). Gateways depend on the contract, and providers implement it, in the same way container runtimes depend on CNI.

```mermaid
flowchart LR
    agent["Agent"] -- "bearer JWT" --> gw

    subgraph gw["Any AI gateway"]
        direction TB
        ag["agentgateway"]
        kong["Kong"]
        wso2["WSO2 AI Gateway"]
    end

    gw --> cx

    subgraph cx["Context Gateway"]
        direction TB
        mcp["/mcp<br/>MCP tools, resources, prompts"]
        rest["/cx/v1<br/>REST + OpenAPI, SQL tables, memory"]
        augment["/cx/v1/augment<br/>context for LLM requests"]
        chat["/v1/chat/completions<br/>chat passthrough (optional)"]
        a2a["/a2a<br/>agent-to-agent"]
    end

    cx --> store[("Knowledge spaces<br/>SQLite · Postgres · Qdrant")]
```

----

## Why Context Gateway

- **Isolation before ranking.** Access is enforced inside every store query. Ranking statistics come only from what the caller may read, so hidden documents can't change results, their order, or their scores.
- **Delegation is an intersection.** An agent acting for a user sees only what both of them may read.
- **Retrieval that holds up.** Hybrid search, contextual chunks, neighbour expansion, de-duplication, freshness, follow-up question handling, a knowledge graph, and read-only SQL over tables.
- **Memory per agent and user.** Agents remember what a user tells them, mem0-style, ranked by relevance, recency and importance. Each memory belongs to one agent acting for one user (or, opt-in, to the user across agents), can expire, and is recalled into LLM requests automatically.
- **Versioned spaces.** Every sync that changes a space builds a new version and switches to it only if every source succeeded. Roll back in one call (`cx rollback engineering --to v3`), and label snapshots that are never pruned.
- **Ready to operate.** Admin views of sync status, memories and the audit log; daily token quotas per agent; a permission-safe result cache; and signed webhooks that re-sync a space the moment its source changes.
- **Content is untrusted.** Secrets are redacted, prompt injections are flagged, and every read and denial is audited.
- **Everything is a plug point.** Stores, connectors, parsers, chunkers, models, guardrails and policy are each chosen in `cx.yaml`. SQLite and keyword search work with no other services running.
- **Proven, not promised.** One isolation contract runs against every backend. CI gates every change on leaks and recall.
- **Small on purpose.** The core (`src/`) stays under 3,000 lines of Python until 1.0, enforced in CI. Providers, guardrails, models and extensions are modules (`modules/`) you swap or leave out. Libraries do the heavy lifting.

## To start using Context Gateway

```bash
python3 -m venv .venv && .venv/bin/pip install -e .
.venv/bin/cx serve                                        # REST + MCP on :8080
```

```bash
TOKEN=$(.venv/bin/cx token dev-assistant --group engineering)   # local development token
curl -s localhost:8080/cx/v1/search -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"query": "how do I roll back a deployment?"}'
```

```bash
TOKEN=$(.venv/bin/cx token dev-assistant --act alice)   # the agent acting for user alice
curl -s localhost:8080/cx/v1/memories -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"messages": "I deploy with canary releases"}'
curl -s "localhost:8080/cx/v1/memories?query=deploy" -H "Authorization: Bearer $TOKEN"
```

- **MCP clients:** connect to `http://localhost:8080/mcp` with the same bearer token.
- **API docs:** browse them at `http://localhost:8080/cx/v1/docs`.
- **Behind a gateway:** run one of the stacks below.

| Stack | Command |
|---|---|
| Context Gateway alone | `docker compose -f deploy/compose.yaml up --build` |
| agentgateway × Context Gateway | `docker compose -f deploy/gateways/agentgateway/compose.yaml up --build` |
| Kong × Context Gateway | `docker compose -f deploy/gateways/kong/compose.yaml up --build` |
| WSO2 AI Gateway × Context Gateway | see [deploy/gateways/wso2](deploy/gateways/wso2/README.md) |

Optional features are install extras: `.[vector]` (semantic search), `.[postgres]`, `.[qdrant]`, `.[nats]`, `.[otel]`, `.[train]`, or `.[all]`. Without them, Context Gateway falls back to built-in defaults.

## To start developing Context Gateway

```bash
make install                         # .venv with the dev extras
make test lint                       # unit and contract tests, ruff
make smoke GATEWAY=kong              # a gateway stack end to end
```

The repository layout and the live-service test switches are covered in [docs/development.md](docs/development.md).

## Documentation

| Topic | Where |
|---|---|
| Features and use cases | [FEATURES.md](FEATURES.md) |
| Operations, bindings, MCP tools | [docs/reference.md](docs/reference.md#operations) |
| Access model and identity | [docs/reference.md](docs/reference.md#access-model) |
| Memory | [docs/reference.md](docs/reference.md#memory) |
| Admin, quotas, cache and webhooks | [docs/reference.md](docs/reference.md#operating-it) |
| Retrieval quality features | [docs/reference.md](docs/reference.md#retrieval-quality) |
| Ingestion, evaluation and training pipelines | [docs/reference.md](docs/reference.md#pipelines) |
| Plug points and configuration | [docs/reference.md](docs/reference.md#plug-points), [cx.yaml](cx.yaml) |
| Conformance | [docs/reference.md](docs/reference.md#conformance) |
| Development | [docs/development.md](docs/development.md) |

## Project status

Context Gateway is at **0.0.7**, an early release. APIs and configuration may change before 1.0.

- **Verified end to end:** SQLite, Postgres + pgvector, Qdrant, NATS and Valkey (as live services), plus the agentgateway and Kong stacks.
- **Tested against stand-ins only:** the WSO2 stack, the GitHub and Confluence connectors, and the LLM-backed plugins.

## Contributing

Issues and pull requests are welcome. Before opening a pull request, make sure these pass:

```bash
ruff check . && pytest -q && cx eval --min-recall 0.9 --min-mrr 0.8
```

Code style: small modules, a one-line docstring for each public piece, short single-line comments, and a test for every behaviour.

## License

Copyright 2026 CXT2. Context Gateway is licensed under the [Apache License 2.0](LICENSE).
