---
title: Environment variables
---

Context Gateway reads the variables below itself. Anything else comes in through `env:NAME` references in
[`values.yaml`](./configuration.md), where you choose the names.

## Command line and server

| Variable | Default | Meaning |
|---|---|---|
| `GATEWAY_VALUES` | `./values.yaml` if present | Configuration file, same as `-c`, or the text of `values.yaml` itself. In the image, `/app/values.yaml`. The containerd deploy sets it from the repository variable of the same name |
| `DATA_DIR` | `./.contextgw` beside the config file | Where paths under `.contextgw/` in `values.yaml` resolve. `/data` in the image |
| `HOST` | `0.0.0.0` | Listen address of `cx serve` |
| `PORT` | `8080` | Listen port of `cx serve`. With the image, set it and publish the same port: `-e PORT=80 -p 80:80` |
| `CX_SERVER` | `identity.resource`, else `http://localhost:8080` | Gateway URL for `cx login`, `cx logout` and `cx whoami` |
| `XDG_CONFIG_HOME` | `~/.config` | Where `cx login` keeps its credentials, under `contextgw/credentials.json` |
| `AUDIT_KEY` | none | Keys the audit log's hash chain, so someone who can write the file cannot recompute it. See [Observability](../administrator/observability.md) |
| `GATEWAY_TOKEN` | none | Token for `cx conformance` |
| `GATEWAY_RESTRICTED_TOKEN` | none | Narrower token for the isolation checks of `cx conformance` |

## Store

These take precedence over the `storage` keys in `values.yaml`.

| Variable | Default | Meaning |
|---|---|---|
| `DB_DSN` | none, required | PostgreSQL connection string, for example `postgresql://contextgw:***@pg.example.com:5432/contextgw` |
| `QDRANT_URL` | none, required | Qdrant URL |
| `QDRANT_API_KEY` | none | Qdrant API key |
| `QDRANT_COLLECTION` | `contextgw` | Qdrant collection |

## Data in a bucket

Read by the image's entrypoint. See [Data in a bucket](../installation/overview.md#data-in-a-bucket).

| Variable | Default | Meaning |
|---|---|---|
| `BLOB_URL` | none | `https://<endpoint>/<bucket>` of an S3-compatible bucket that keeps `/data` under `contextgw/` |
| `BLOB_ACCESS_KEY` | none | Access key for the bucket |
| `BLOB_SECRET_KEY` | none | Secret key for the bucket |
| `BLOB_REGION` | from an Amazon S3 URL, else `auto` | Signing region |

Without `DB_DSN` or `QDRANT_URL`, the gateway exits at startup with `set DB_DSN and QDRANT_URL: the store needs PostgreSQL and Qdrant`, or names the one that is missing.

## Outbound calls

Connectors, key discovery, parsers and LLM plugins never call cloud metadata or link-local addresses. These variables
tighten that further.

| Variable | Default | Meaning |
|---|---|---|
| `EGRESS_BLOCK_PRIVATE` | off | `1`, `true` or `yes` refuses every non-public address |
| `EGRESS_ALLOW` | empty | Comma-separated CIDRs still allowed when private addresses are blocked |

The chat passthrough, OPA, Valkey and databases are operator settings and are not filtered. The guard resolves names
before the call, so it does not stop DNS rebinding. Use an egress proxy where that matters.

## Services the gateway reads by itself

Used when `values.yaml` does not set the key. A value in the file wins.

| Variable | Setting | Default in the image |
|---|---|---|
| `VALKEY_URL` | `limits.rate_store`, `limits.cache_store` | `valkey://127.0.0.1:6379` |
| `NATS_URL` | `events.nats` | `nats://127.0.0.1:4222` |
| `OPA_URL` | `policy`, as `{type: opa, url: $OPA_URL}`; unset, `grants` | `http://127.0.0.1:8181/v1/data/contextgw/allow` |
| `OTLP_ENDPOINT` | `telemetry.otlp_endpoint` | none: traces stay local |

Valkey, NATS and OPA run inside the image on `127.0.0.1`. Set the variable to use an external service instead.

## Names used in examples

These names are conventions in comments, examples and the console. Nothing reads them unless your configuration
references them.

| Variable | Typical use |
|---|---|
| `WEBHOOK_SECRET` | `pipeline.webhook_secret: env:WEBHOOK_SECRET` |
| `OPENAI_API_KEY` | `llm.api_key: env:OPENAI_API_KEY` |
| `GITHUB_TOKEN` | A `github` connector's `token` |
| `CONFLUENCE_TOKEN` | A `confluence` connector's `token` |
| `GRAPH_CLIENT_ID`, `GRAPH_CLIENT_SECRET` | A `sharepoint` connector's `client_id` and `client_secret` |
| `GOOGLE_CREDENTIALS` | A `google-drive` connector's service account key, as JSON |
| `S3_ACCESS_KEY`, `S3_SECRET_KEY` | An `s3` connector's `access_key` and `secret_key` |
| `ZENDESK_TOKEN` | A `zendesk` connector's `token` |

## Model downloads and caches

These belong to the underlying libraries.

| Variable | Meaning |
|---|---|
| `HF_HOME` | Where Hugging Face models are cached |
| `HF_HUB_OFFLINE` | `1` never downloads models |
| `TIKTOKEN_CACHE_DIR` | Where `tiktoken` caches encodings |

The image sets `HF_HOME=/data/cache/huggingface` and `TIKTOKEN_CACHE_DIR=/data/cache/tiktoken`, so downloads survive restarts.

## Deployment stacks

| Variable | Used by | Meaning |
|---|---|---|
| `DOCLING_SERVE_API_KEY` | `deploy/compose.yaml` | API key of the optional Docling service |
| `ADMIN_USERNAME` | WSO2 stack | Gateway controller user (`admin`) |
| `ADMIN_PASSWORD` | WSO2 stack | Gateway controller password (required) |
| `WSO2_GATEWAY_DIR` | WSO2 stack | Folder of the WSO2 release bundle (`./wso2apip-ai-gateway-1.2.0`) |
| `CONTROLLER` | `deploy/gateways/wso2/register.sh` | Management API base URL |
| `DIR` | `deploy/gateways/wso2/register.sh` | Folder of the resource files (`/wso2`) |

## Build and publishing

| Variable | Default | Meaning |
|---|---|---|
| `VENV` | `.venv` | Virtualenv used by `make` |
| `NAME` | `admin` | Who `make console-link` signs in |
| `VERSION` | none | Version for `make release` |
| `PWFLAGS` | none | Extra flags for `playwright install` in `make console-smoke` |
| `GATEWAY` | `kong` | Stack for `make smoke` |
| `CXT` | `.venv/bin/cx` | The `cx` command used by `scripts/smoke.sh` |

## Tests

| Variable | Enables |
|---|---|
| `CX_TEST_STORE` | `memory` runs the tests on an in-process store even when PostgreSQL and Qdrant are up |
| `DB_DSN` | PostgreSQL for the tests (default `postgresql://contextgw:contextgw@localhost:5432/contextgw`) |
| `QDRANT_URL` | Qdrant for the tests (default `http://localhost:6333`) |
| `NATS_URL` | NATS round trip and audit stream |
| `VALKEY_URL` | Rate limits and request counts shared across replicas |
| `TRAIN_TEST` | `1` runs a real fine-tune, which downloads a model |
