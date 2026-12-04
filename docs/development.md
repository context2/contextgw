# Developing Context Gateway

## Repository layout

```
src/                   the core `cx` package: contracts, operations and bindings (imports read `from cx...`)
  main.py              CLI: serve · reindex · eval · train · token
  api/                 bindings: mcp.py, openapi.py (the FastAPI app)
    v1/                REST at /cx/v1: routes.py, schemas.py, dependencies.py (bearer auth)
  core/                model (types, plugin protocols), config, plugins (the registry)
  gateway/             main.py (build_app), routes.py (chat passthrough, A2A)
  services/            context.py (the operations), memory.py (memory ownership)
    ingest/            pipeline, parsers, chunkers, default enrichment
    retrieval/         default tokenizer, embedder selection, SQL tables
  db/                  models.py (store contract, versions, BM25, fusion), crud.py (open_store)
modules/               plug-ins, installed as cx.<module>; swap them, or write your own as "package.module:Class"
  providers/           where context comes from and lives:
                       sql.py (SQLite, Postgres) · qdrant.py (vector) · files.py · saas.py (GitHub, Confluence) ·
                       apis.py (any JSON API) · events.py (NATS) · memory.py (verbatim, LLM) · base.py (shared helpers) ·
                       resilience.py (timeouts, bounded retries, circuit breakers, credential-free URLs)
  guardrails/          enforcement layers, in request order:
                       identity.py (JWT, JWKS, delegation) · authorization.py (grants, OPA; fail closed) ·
                       request.py (rate limits, token quotas) · content.py (secrets, PII, prompt injection)
  models/              AI models: llm.py (chat client) · embedders.py (sentence-transformers, cross-encoder,
                       tiktoken) · enrich.py (LLM context, entities, rewriting, summaries) · docling.py (PDF, Office)
  extensions/          quality.py (golden-set evaluation, fine-tuning) · a2a.py (A2A binding) · telemetry.py (OTel)
tests/
  test_api/            REST, MCP, A2A, events, identity
  test_services/       operations, isolation, pipelines, plugins, quality features, stores
  test_security/       0.0.7 security suite: authentication, authorization, AI safety, audit (every backend)
examples/
  knowledge/           sample spaces: engineering (guide, incident review, release-log.csv), company
  eval/                golden question set
deploy/                compose.yaml, gateways/ (one compose stack per gateway), k8s/ (Kubernetes spec)
scripts/               smoke.sh: a gateway stack end to end; bench.py measures the stores
console/               the web console: React and Oxygen UI, served at /console (make console)
```

`src/` holds what every deployment runs and nothing optional. Anything that is swapped, optional or backed by a
third-party service is a module. `src/` refers to modules only by name, through the plugin registry
(`core/plugins.py`) and a few default imports. In a wheel, `modules/<name>` installs as `cx.<name>`. From a checkout,
`src/__init__.py` finds `modules/` beside it, and editable installs (`pip install -e .`) go through `.editable/cx`, a
link to `src/`.

## Tests and checks

The core stays under 3,000 lines of Python (`src/**/*.py`, counted with `wc -l`) until 1.0, and CI fails above that.
`modules/` is not counted.

```bash
.venv/bin/pytest -q                   # unit + contract tests (sqlite, in-memory qdrant)
.venv/bin/ruff check .
scripts/smoke.sh kong                 # a gateway stack end to end (also: agentgateway)
```

Live-service tests switch on when their service is reachable. CI runs all of them:

| Variable | Enables |
|---|---|
| `CX_PG_DSN` | Postgres contract and security tests |
| `CX_QDRANT_URL` | Qdrant server (instead of in-memory) |
| `CX_NATS_URL` | NATS round trip and audit stream |
| `CX_VALKEY_URL` | rate limits and request counts shared across replicas |
| `CX_TRAIN_TEST=1` | a real fine-tune (downloads a model) |
