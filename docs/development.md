# Developing Context Gateway

## Repository layout

```
cxd/
  cli.py          serve · reindex · eval · train · token
  core/           model, config, schemas, plugin registry, the operations (context.py), llm, telemetry
  api/            REST + MCP server, A2A, NATS events
  security/       JWT identity, access policy (grants, OPA), guardrails, rate limits
  ingest/         pipeline, connectors (files, GitHub, Confluence), parsers, chunkers, enrichment
  retrieval/      stores/ (SQLite, Postgres, Qdrant), embeddings, reranking, token budgets, SQL tables
  quality/        golden-set evaluation, embedding fine-tuning
samples/          sample data
  knowledge/      sample spaces: engineering (guide, incident review, release-log.csv), company
  eval/           golden question set
gateways/         one compose stack per gateway + smoke.sh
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
