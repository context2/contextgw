---
title: Environment variables
---

Context Gateway reads few variables itself. Most come in through `env:NAME` references in
[`cx.yaml`](./configuration.md), where you choose the names.

## Command line and server

| Variable | Default | Meaning |
|---|---|---|
| `GATEWAY_CONFIG` | `./cx.yaml` if present | Configuration file, same as `-c` |
| `HOST` | `0.0.0.0` | Listen address of `cx serve` |
| `PORT` | `8080` | Listen port of `cx serve` |
| `GATEWAY_TOKEN` | none | Token for `cx conformance` |
| `GATEWAY_RESTRICTED_TOKEN` | none | Narrower token for the isolation checks of `cx conformance` |

## Outbound calls

Connectors, key discovery, parsers and LLM plugins never call cloud metadata or link-local addresses. These variables
tighten that further.

| Variable | Default | Meaning |
|---|---|---|
| `EGRESS_BLOCK_PRIVATE` | off | `1`, `true` or `yes` refuses every non-public address |
| `EGRESS_ALLOW` | empty | Comma-separated CIDRs still allowed when private addresses are blocked |

The chat passthrough, OPA, Valkey and databases are operator settings and are not filtered. The guard resolves names
before the call, so it does not stop DNS rebinding. Use an egress proxy where that matters.

## Referenced by the shipped cx.yaml

| Variable | Setting | Set by `deploy/compose.yaml` |
|---|---|---|
| `VALKEY_URL` | `limits.rate_store` | `valkey://valkey:6379` |
| `OPA_URL` | `policy.url` | `http://opa:8181/v1/data/cx/allow` |
| `OTLP_ENDPOINT` | `telemetry.otlp_endpoint` | `http://otel-collector:4318` |

The Kubernetes spec sets the same three, with OPA and the collector on `127.0.0.1`.

## Names used in examples

These names are conventions in comments, examples and the console. Nothing reads them unless your configuration
references them.

| Variable | Typical use |
|---|---|
| `PG_DSN` | `storage.dsn: env:PG_DSN` |
| `WEBHOOK_SECRET` | `pipeline.webhook_secret: env:WEBHOOK_SECRET` |
| `OPENAI_API_KEY` | `llm.api_key: env:OPENAI_API_KEY` |
| `GITHUB_TOKEN` | A `github` connector's `token` |
| `CONFLUENCE_TOKEN` | A `confluence` connector's `token` |
| `GRAPH_CLIENT_ID`, `GRAPH_CLIENT_SECRET` | A `sharepoint` connector's `client_id` and `client_secret` |
| `GOOGLE_CREDENTIALS` | A `google-drive` connector's service account key, as JSON |
| `S3_ACCESS_KEY`, `S3_SECRET_KEY` | An `s3` connector's `access_key` and `secret_key` |
| `ZENDESK_TOKEN` | A `zendesk` connector's `token` |
| `SERVICENOW_PASSWORD` | A `servicenow` connector's `password` |

## Model downloads and caches

These belong to the underlying libraries.

| Variable | Meaning |
|---|---|
| `HF_HOME` | Where Hugging Face models are cached |
| `HF_HUB_OFFLINE` | `1` never downloads models |
| `TIKTOKEN_CACHE_DIR` | Where `tiktoken` caches encodings |

The Kubernetes spec keeps `HF_HOME` and `TIKTOKEN_CACHE_DIR` on the state volume, so downloads survive restarts.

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
| `ADMIN` | `me` | Token subject for `make token` |
| `TTL` | `28800` | Token lifetime for `make token` |
| `GATEWAY` | `kong` | Stack for `make smoke` |
| `UPLOAD` | ask | `yes` or `no` for `make modules` |
| `CXT` | `.venv/bin/cx` | The `cx` command used by `scripts/smoke.sh` |
| `R2_ACCOUNT_ID` | none | Cloudflare account, to upload modules |
| `R2_ACCESS_KEY_ID` | none | R2 access key |
| `R2_SECRET_ACCESS_KEY` | none | R2 secret key |
| `R2_BUCKET` | none | R2 bucket |
| `R2_PREFIX` | empty | Optional key prefix in the bucket |

## Tests

| Variable | Enables |
|---|---|
| `PG_DSN` | Postgres contract and security tests |
| `QDRANT_URL` | A Qdrant server instead of in-memory Qdrant |
| `NATS_URL` | NATS round trip and audit stream |
| `VALKEY_URL` | Rate limits and request counts shared across replicas |
| `TRAIN_TEST` | `1` runs a real fine-tune, which downloads a model |
