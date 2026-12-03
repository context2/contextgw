<p><img src="docs/logo.svg" width="56" height="56" alt="CXT2 logo"></p>

# Context Gateway

[![Version](https://img.shields.io/badge/version-0.0.7-blue)](CHANGELOG.md)
[![Python](https://img.shields.io/badge/python-3.11%2B-3776ab)](pyproject.toml)
[![MCP](https://img.shields.io/badge/MCP-streamable%20HTTP-black)](docs/reference.md#every-way-in)
[![License](https://img.shields.io/badge/license-Apache%202.0-green)](pyproject.toml)

----

Context Gateway (`cx`) is an open-source **context gateway for AI agents**. Agents ask it for knowledge. It answers with passages that are cited, filtered to what the caller may read, guardrailed, and sized to a token budget. It sits behind any AI gateway (agentgateway, Kong, WSO2 AI Gateway, or none), and connecting one takes configuration only.

Every binding speaks an open standard: MCP, OpenAPI 3.1, A2A, RFC 9457 errors, OAuth 2.0 bearer tokens with RFC 9728 metadata, OpenID Connect Discovery, W3C Trace Context and CloudEvents. `cx conformance` checks any context provider, Context Gateway included, for discovery, schemas, errors, auth and isolation.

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

## How to run it, step by step

You need Python 3.11 or newer. The web console also needs Node.js and pnpm, and the gateway stacks need Docker.

**1. Install**

```bash
python3 -m venv .venv
.venv/bin/pip install -e .                  # core only
.venv/bin/pip install -e ".[vector]"        # optional: semantic search (local MiniLM embeddings)
.venv/bin/pip install -e ".[all]"           # optional: every extra (Postgres, Qdrant, NATS, Valkey, ...)
```

**2. Index the knowledge and start the server**

```bash
.venv/bin/cx reindex                        # sync the spaces in cx.yaml into the store, then exit
.venv/bin/cx serve                          # REST + MCP on :8080 (HOST and PORT env vars override)
.venv/bin/cx -c path/to/cx.yaml serve       # use another config file
```

With no `cx.yaml` it still starts, with local sign-in, no spaces and the console on.

**3. Get a token and call it**

```bash
TOKEN=$(.venv/bin/cx token dev-assistant --group engineering)    # an agent in group engineering
TOKEN=$(.venv/bin/cx token dev-assistant --act alice)             # an agent acting for user alice
curl -s localhost:8080/cx/v1/health
curl -s localhost:8080/cx/v1/search -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"query": "how do I roll back a deployment?"}'
```

- **REST API docs:** `http://localhost:8080/cx/v1/docs`
- **MCP endpoint:** `http://localhost:8080/mcp`, with the same bearer token

**4. Optional: the web console**

```bash
make console                                              # builds console/dist (pnpm install + pnpm build)
.venv/bin/cx token console-admin --group cx-admins        # sign-in token for the console (or: make token)
```

Set `console.enabled: true` in `cx.yaml`, restart `cx serve`, open `http://localhost:8080/console`, and paste the token.
The group must match a grant in `admin:` in `cx.yaml` (`group:cx-admins` by default). To work on the console with live
reload, run `cd console && pnpm install && pnpm dev`; it serves on :3000 and sends API calls to the local `cx serve`.

**5. Optional: run with Docker or behind an AI gateway**

```bash
docker compose -f deploy/compose.yaml up --build                              # Context Gateway alone, on :8080
docker compose -f deploy/gateways/agentgateway/compose.yaml up --build        # behind agentgateway
docker compose -f deploy/gateways/kong/compose.yaml up --build                # behind Kong
```

For WSO2 AI Gateway, see [deploy/gateways/wso2](deploy/gateways/wso2/README.md).

**6. Operate it**

```bash
.venv/bin/cx versions engineering                     # list a space's versions
.venv/bin/cx snapshot engineering --label before-v2   # label a version so it is never pruned
.venv/bin/cx rollback engineering --to v3             # serve an earlier version
.venv/bin/cx resume engineering                       # let syncs update it again
.venv/bin/cx eval --min-recall 0.9 --min-mrr 0.8      # score retrieval on the golden set
.venv/bin/cx conformance http://localhost:8080 --token "$TOKEN"   # check any context provider (needs .[conformance])
.venv/bin/cx --help                                   # every command
```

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
| Features and use cases | [docs/FEATURES.md](docs/FEATURES.md) |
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
