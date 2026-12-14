---
title: Install with Docker Compose
---

`deploy/compose.yaml` builds the Context Gateway image and runs it. The image bundles Valkey, NATS and Open Policy Agent, so the gateway needs only PostgreSQL and Qdrant.

| Service | Role | Published port |
|---|---|---|
| `provider` | Context Gateway, with Valkey, NATS and OPA inside | 8080 |
| `postgres` | PostgreSQL 17 (user, password and database `contextgw`), profile `local` | none |
| `qdrant` | Qdrant `v1.20.3`, profile `local` | none |
| `docling` | Optional document parsing, profile `docling` | 5001 |

The image is based on `python:3.14-slim` and installs the `onnx`, `documents`, `tiktoken` and `nats` extras. See [The image](overview.md#the-image) for what runs inside it.

## Start

From the repository root, with local databases:

```bash
docker compose -f deploy/compose.yaml --profile local up --build -d --wait
```

With your own databases, set `DB_DSN` and `QDRANT_URL` and run without the profile:

```bash
export DB_DSN=postgresql://contextgw:***@pg.example.com:5432/contextgw
export QDRANT_URL=https://qdrant.example.com:6333 QDRANT_API_KEY=***
docker compose -f deploy/compose.yaml up --build -d --wait
```

The models are downloaded when the server first starts, so the container needs outbound HTTPS.

```bash
curl -s localhost:8080/cx/v1/health
```

The result contains `"status":"ok"`.

## Get a token and search

Mint the token inside the container:

```bash
TOKEN=$(docker compose -f deploy/compose.yaml exec -T provider cx token dev-assistant --group engineering)

curl -s localhost:8080/cx/v1/search \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"query": "how do I roll back a deployment?"}'
```

The results include the `service-deployment` document.

## Console

```bash
docker compose -f deploy/compose.yaml exec provider cx console-link
```

Open the link it prints to sign in to the console once. For the admin API, `cx token me --role admin` prints a token.

## Configuration and data

- The named volume `data` is mounted at `/data`. It holds uploads, the audit log, console settings, the development keys, installed modules and model caches. No database lives there.
- `values.yaml` and `examples/` are copied into the image. After you change them, run `up --build` again, or mount your own file over `/app/values.yaml`, or elsewhere with `GATEWAY_VALUES` set to it.
- A folder source must exist inside the container. Copy it into the image or add a volume.
- Compose passes `DB_DSN`, `QDRANT_URL`, `QDRANT_API_KEY`, `OTLP_ENDPOINT` and `BLOB_URL`, `BLOB_ACCESS_KEY` and `BLOB_SECRET_KEY` (see [Data in a bucket](overview.md#data-in-a-bucket)) to the provider. `VALKEY_URL`, `NATS_URL` and `OPA_URL` default to the services inside the image.
- Other environment variables, such as an LLM API key, are not passed through. Add them under `environment:` of the `provider` service.

## Traces

Recent traces are on the console's **Traces** page. To forward them to your own backend as well, set `OTLP_ENDPOINT`; the collector inside the image sends them on. See [Observability](../administrator/observability.md).

## Optional: Docling

```bash
docker compose -f deploy/compose.yaml --profile local --profile docling up --build -d
```

Then set the parser in `values.yaml` (or on the console's Models page) and rebuild:

```yaml
pipeline:
  parsers:
    application/pdf: {type: docling-serve, url: http://docling:5001}
```

If you set `DOCLING_SERVE_API_KEY` for the Docling service, add `api_key: env:DOCLING_SERVE_API_KEY` to the parser and pass the variable to `provider` as well.

## Behind an AI gateway

Each stack under `deploy/gateways/` runs the provider with `postgres` and `qdrant`, and puts a gateway in front of it. It mounts your local `.contextgw/jwks.json` into `/data/jwks.json`, so the gateway verifies signed JWTs. Stop the stack above first.

```bash
.venv/bin/cx token dev-assistant --jwt     # creates .contextgw/jwks.json if it does not exist
docker compose -f deploy/gateways/agentgateway/compose.yaml up --build    # MCP on localhost:3000/mcp
docker compose -f deploy/gateways/kong/compose.yaml up --build            # REST and MCP on localhost:8000
```

The WSO2 AI Gateway stack needs WSO2's release bundle. See [AI gateways](../userguide/ai-gateways.md).

With a source install, `make smoke GATEWAY=kong` or `make smoke GATEWAY=agentgateway` starts a stack, checks search and token enforcement, and stops it.

## Stop

```bash
docker compose -f deploy/compose.yaml down
```

Add `-v` to also delete the `data`, `postgres-data` and `qdrant-data` volumes.
