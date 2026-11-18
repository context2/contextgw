# Developing Context Gateway

## Repository layout

```
src/                   the `cx` package (hatch maps src/ to cx, so imports read `from cx...`)
  main.py              CLI: serve · reindex · eval · train · token
  api/                 bindings: mcp.py, a2a.py, events.py (NATS), openapi.py (the FastAPI app)
    v1/                REST at /cx/v1: routes.py, schemas.py, dependencies.py (bearer auth)
  core/                model, config, security (JWT identity, grants/OPA policy), logging (OpenTelemetry), plugins, llm
  gateway/             main.py (build_app), routes.py (chat passthrough, A2A), middleware.py (rate limits, guardrails)
  services/            context.py (the operations), memory.py (memory plugins)
    ingest/            pipeline, connectors (files, GitHub, Confluence), parsers, chunkers, enrichment
    retrieval/         embeddings, reranking, token budgets, SQL tables
    quality/           golden-set evaluation, embedding fine-tuning
  db/                  models.py (store contract, versions, BM25, fusion), crud.py (open_store),
                       sql.py (SQLite and Postgres on SQLAlchemy Core), qdrant.py; scripts/bench.py measures them
    migrations/        reserved
tests/
  test_api/            REST, MCP, A2A, events, identity
  test_services/       operations, isolation, pipelines, plugins, quality features, stores
examples/
  knowledge/           sample spaces: engineering (guide, incident review, release-log.csv), company
  eval/                golden question set
deploy/                compose.yaml, gateways/ (one compose stack per gateway), k8s/ (reserved)
scripts/               smoke.sh: a gateway stack end to end
frontend/              reserved for the web UI
```

## Tests and checks

The package stays under 3,500 lines of Python (`src/**/*.py`, counted with `wc -l`) until 1.0. CI fails above that.

```bash
.venv/bin/pytest -q                   # unit + contract tests (sqlite, in-memory qdrant)
.venv/bin/ruff check .
scripts/smoke.sh kong                 # a gateway stack end to end (also: agentgateway)
```

Live-service tests switch on when their service is reachable. CI runs all of them:

| Variable | Enables |
|---|---|
| `CX_PG_DSN` | Postgres contract tests |
| `CX_QDRANT_URL` | Qdrant server (instead of in-memory) |
| `CX_NATS_URL` | NATS round trip and audit stream |
| `CX_VALKEY_URL` | rate limits shared across replicas |
| `CX_TRAIN_TEST=1` | a real fine-tune (downloads a model) |
