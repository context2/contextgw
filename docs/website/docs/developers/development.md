---
title: Development
---

## Set up

You need Python 3.11 or newer. The web console also needs Node.js and pnpm, and the gateway stacks need Docker.

```bash
git clone https://github.com/context2/contextgw.git
cd contextgw
make install          # python3 -m venv .venv, then pip install -e ".[dev]"
.venv/bin/cx serve    # REST, MCP and the console on :8080
```

## Repository layout

```text
src/                   the core contextgw package: contracts, operations and bindings (imports read "from contextgw...")
  main.py              the command line
  api/                 bindings: mcp.py, openapi.py (the FastAPI app)
    v1/                REST at /cx/v1: routes.py, schemas.py, dependencies.py (bearer auth)
  core/                model (types, plugin protocols), config, plugins (the registry)
  gateway/             main.py (build_app), routes.py (chat passthrough, A2A, well-known documents)
  services/            context.py (the operations), memory.py (memory ownership)
    ingest/            pipeline, parsers, chunkers, default enrichment
    retrieval/         default tokenizer, embedder selection, SQL tables
  db/                  models.py (store contract, versions, BM25, fusion), crud.py (open_store)
modules/               plug-ins, installed as contextgw.<module>
  connectors/          one file per source: GitHub, Confluence, SharePoint, S3 and the rest
  providers/           stores and shared services: SQL, Qdrant, files, tokens, users, NATS, Valkey, memory,
                       resilience (timeouts, retries, circuit breakers) and the egress guard
  guardrails/          identity, roles, authorization, request limits, content, classifiers, audit, model replies
  models/              LLM client, embedders and rerankers, ONNX models, enrichment, document parsers
  extensions/          web console, OAuth server and SSO, CLI commands (keys, login), A2A, evaluation and
                       training, conformance kit, marketplace, telemetry
  marketplace.toml     every module's description and version
spec/                  cxi.openapi.yaml, the machine-readable specification
console/               the web console, served at /console (make console)
deploy/                compose.yaml, gateway stacks, the Kubernetes spec, OPA policy, the image entrypoint
examples/              sample knowledge spaces and the golden question set
tests/                 test_api, test_services, test_security
scripts/               smoke.sh (a gateway stack end to end), bench.py (store benchmark), modules.py (build and
                       bundle modules), release.py, and the checks CI runs
docs/website/          this documentation site
```

`src/` holds what every deployment runs. `src/` refers to modules by name through the plugin registry
(`src/core/plugins.py`) and a few default imports. In a wheel, `modules/<name>` installs as `contextgw.<name>`. From a
checkout, `src/__init__.py` finds `modules/` beside it, and editable installs go through `.editable/contextgw`, a link to
`src/`.

## Make targets

| Target | What it does |
|---|---|
| `make help` | List the targets (the default) |
| `make install` | Create the virtualenv with the development extras |
| `make hooks` | Install the git hooks: commit message, secrets, lint, comments, modules and console checks, fast tests on push |
| `make check` | The quick checks CI runs first: ruff, comments, versions, modules and the catalogue |
| `make doctor` | Bring the virtualenv up to date and say which services the tests can reach |
| `make test` | Unit and contract tests (`pytest -q`) |
| `make test-local` | Start PostgreSQL, Qdrant, NATS and Valkey with Docker, run every test, stop them |
| `make lint` | `ruff check .` |
| `make package-check` | Build the wheel and check it ships no module code and stays within its size budget |
| `make eval` | Retrieval quality gate: `cx eval --min-recall 0.9 --min-mrr 0.8` |
| `make serve` | Run the server on `:8080` |
| `make smoke GATEWAY=kong` | Run a gateway stack end to end (`kong` or `agentgateway`) |
| `make console` | Build the web console into `console/dist` |
| `make console-lint` | The console's type check, oxlint and stylelint |
| `make console-smoke` | Every console page, desktop and phone, light and dark, in demo mode: errors, overflow and accessibility |
| `make console-link NAME=me` | Print a single-use link that signs an admin in to the console |
| `make start` | Build the console, install the core only, index and serve |
| `make modules` | Build marketplace modules into `dist/modules` |
| `make release VERSION=X.Y.Z` | Cut a release from the CHANGELOG's Unreleased notes |

## Tests and checks

Without PostgreSQL and Qdrant the tests run on an in-process store (`CX_TEST_STORE=memory` forces it); `make test-local` starts the real services. With them, the tests default to `DB_DSN=postgresql://contextgw:contextgw@localhost:5432/contextgw` and
`QDRANT_URL=http://localhost:6333`, and each test uses its own throwaway schema and collection. `make test-local` runs both, or start them yourself:

```bash
docker run -d -e POSTGRES_USER=contextgw -e POSTGRES_PASSWORD=contextgw -e POSTGRES_DB=contextgw -p 5432:5432 postgres:17
docker run -d -p 6333:6333 qdrant/qdrant:v1.20.3
```

```bash
.venv/bin/pytest -q                   # unit and contract tests
.venv/bin/ruff check .
scripts/smoke.sh kong                 # a gateway stack end to end (also: agentgateway)
.venv/bin/python scripts/check_comments.py   # no multi-line comments or docstrings
```

Tests against NATS and Valkey switch on when their variable is set. See
[Environment variables](../reference/environment.md#tests).

| Directory | Covers |
|---|---|
| `tests/test_api` | REST, MCP, A2A, events, identity, configuration, console, conformance |
| `tests/test_services` | Operations, isolation, pipelines, plugins, retrieval features, stores, versions, memory |
| `tests/test_security` | Authentication, authorization, AI safety, guardrails, providers and audit |

The core stays under 3,500 lines of Python until 1.0, counted with `wc -l` over `src/**/*.py`. CI fails above that.
`modules/` is not counted.

## Continuous integration

`.github/workflows/ci.yml` runs on every push and pull request.

| Job | Steps |
|---|---|
| `checks` | Commit messages (on pull requests), ruff, no multi-line comments, versions agree, modules rebuild to their recorded versions, the website catalogue is current, and a secrets scan |
| `test` | Python 3.13 with PostgreSQL, Qdrant, NATS and Valkey services: ruff, the core line budget, pytest, the retrieval quality gate, then the ONNX model tests |
| `package` | `scripts/check_package.py`: the wheel ships no module code and stays in its size budget |
| `console` | `make console`, `make console-lint` and `make console-smoke` with pnpm and Node 24 |
| `image` | Builds the image and checks it starts its bundled services and refuses to run without a database |
| `gateways` | After `test`: `scripts/smoke.sh` for `kong` and `agentgateway` |

Other workflows run CodeQL, a weekly dependency audit (`security.yml`), the release (`release.yml`, on a `v*` tag: it checks the version and publishes the image) and the containerd deploy (`deploy.yml`).

To match the `test` job locally, install the same extras:

```bash
.venv/bin/pip install -e ".[dev,documents,nats,tiktoken,multilingual]"
```

CI does not set `TRAIN_TEST`, so the real fine-tuning test does not run there.

## Web console

```bash
make console                      # production build into console/dist
cd console && pnpm install && pnpm dev   # live reload on :3000, proxies /cx to the gateway on :8080
```

## Design notes

- **Reads take no lock.** Qdrant filters on the caller's access payload before scoring, and hits are re-checked
  against Postgres. Postgres takes the top 1,000 keyword candidates by `ts_rank` (term frequency only) before BM25.
- **Syncs batch their work.** All document hashes are looked up in one query, and chunks are embedded in batches
  of 256.
- **Ranking is shared.** The store only returns candidates the caller may see. BM25 and fusion run in one place, and
  the store passes the isolation contract in `tests/test_services/test_stores.py`.
- **NATS never blocks.** The connection retries in the background, and search keeps working while NATS is down.
  Messages on `cx.ingest` carry `op` (`upsert` or `delete`), `space_id`, `document_id`, `content` and `acl`.

## Benchmark a store

```bash
.venv/bin/python scripts/bench.py --chunks 100000 --dsn "$DB_DSN"       # PostgreSQL
```

## Publish marketplace modules

`make modules` builds one wheel per module listed in `modules/marketplace.toml` into `dist/modules` and records the new versions. A module's dependencies
are its extra's requirements from `pyproject.toml`, if it has an extra, and its code is
`modules/connectors/<name>.py`, if that file exists. Builds are reproducible, so an unchanged module gives the same sha256. See [Modules](./modules.md).

The gateway's own connectors live under `modules/connectors` and are loaded as `contextgw.connectors`. Register a new connector in `CONNECTORS` in
`src/core/plugins.py`.

If you change a module's requirements or code, bump its version in `modules/marketplace.toml`. The image bundles every module with its dependency lock when it is built.

## Documentation site

See `docs/website/README.md` in the repository.
