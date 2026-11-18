# Developing cx

## Repository layout

```
cx/
  cli.py          serve · reindex · eval · train · token
  core/           model, config, schemas, plugin registry, the operations (context.py), llm, telemetry
  api/            REST + MCP server, A2A, NATS events
  security/       JWT identity, access policy (grants, OPA), guardrails, rate limits
  ingest/         pipeline, connectors (files, GitHub, Confluence), parsers, chunkers, enrichment
  retrieval/      stores/ (SQLite, Postgres, Qdrant), embeddings, reranking, token budgets, SQL tables
  quality/        golden-set evaluation, embedding fine-tuning
knowledge/        sample spaces: engineering (guide, incident review, release-log.csv), company
eval/             golden question set
gateways/         one compose stack per gateway + smoke.sh
conformance/      black-box CXI conformance kit for any provider
tests/            unit, contract and live-service tests
```

## Tests and checks

```bash
.venv/bin/pytest -q                   # unit + contract tests (sqlite, in-memory qdrant)
.venv/bin/ruff check .
gateways/smoke.sh kong                # a gateway stack end to end (also: agentgateway)
```

Live-service tests switch on when their service is reachable. CI runs all of them:

| Variable | Enables |
|---|---|
| `CX_PG_DSN` | Postgres contract tests |
| `CX_QDRANT_URL` | Qdrant server (instead of in-memory) |
| `CX_NATS_URL` | NATS round trip and audit stream |
| `CX_VALKEY_URL` | rate limits shared across replicas |
| `CX_TRAIN_TEST=1` | a real fine-tune (downloads a model) |

## Conformance kit

`conformance/` is a black-box kit that checks any CXI provider over REST: capabilities, identity, space isolation, citations, no leaks, token budgets, error codes and injection flags. It runs against cx in CI.

```bash
CXI_URL=http://localhost:8080 CXI_SPACE=engineering CXI_WRITER_GRANT=agent:dev-assistant \
CXI_WRITER_TOKEN=$(cx token dev-assistant --group engineering) CXI_OUTSIDER_TOKEN=$(cx token random-bot) \
pytest conformance
```
