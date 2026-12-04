---
title: Install with Docker Compose
---

`deploy/compose.yaml` builds Context Gateway and runs it with its companion services.

| Service | Role | Published port |
|---|---|---|
| `provider` | Context Gateway | 8080 |
| `valkey` | Request and token counters | none |
| `opa` | Open Policy Agent with the policy in `deploy/opa` | none |
| `otel-collector` | Receives traces and audit events | none |
| `jaeger` | Trace UI | 16686 |
| `docling` | Optional document parsing, profile `docling` | 5001 |

The image is based on `python:3.13-slim` and installs the `onnx`, `documents` and `tiktoken` extras.

:::caution
The image does not include the web console build, so `/console` is not served.
:::

## Start

From the repository root:

```bash
docker compose -f deploy/compose.yaml up --build -d --wait
```

The models are downloaded when the server first starts, so the container needs outbound HTTPS.

```bash
curl -s localhost:8080/cx/v1/health
```

The result contains `"status":"ok"`. The trace UI is at `http://localhost:16686`.

## Get a token and search

Mint the token inside the container:

```bash
TOKEN=$(docker compose -f deploy/compose.yaml exec -T provider cx token dev-assistant --group engineering)

curl -s localhost:8080/cx/v1/search \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"query": "how do I roll back a deployment?"}'
```

The results include the `service-deployment` document.

## Configuration and data

- The repository's `.cx/` folder is mounted at `/app/.cx`. It holds the SQLite store, the audit log and the development keys.
- `cx.yaml` and `examples/` are copied into the image. After you change them, run `up --build` again.
- A folder source must exist inside the container. Copy it into the image or add a volume.
- Compose sets `OPA_URL`, `VALKEY_URL` and `OTLP_ENDPOINT` for the provider.
- Other environment variables, such as an LLM API key, are not passed through. Add them under `environment:` of the `provider` service.

## Optional: Docling

```bash
docker compose -f deploy/compose.yaml --profile docling up --build -d
```

Then set the parser in `cx.yaml` and rebuild:

```yaml
pipeline:
  parsers:
    application/pdf: {type: docling-serve, url: http://docling:5001}
```

If you set `DOCLING_SERVE_API_KEY` for the Docling service, add `api_key: env:DOCLING_SERVE_API_KEY` to the parser and pass the variable to `provider` as well.

## Behind an AI gateway

Each stack under `deploy/gateways/` reuses the same provider service and puts a gateway in front of it. Stop the stack above first.

```bash
.venv/bin/cx token dev-assistant     # creates .cx/jwks.json if it does not exist
docker compose -f deploy/gateways/agentgateway/compose.yaml up --build    # MCP on localhost:3000/mcp
docker compose -f deploy/gateways/kong/compose.yaml up --build            # REST and MCP on localhost:8000
```

The WSO2 AI Gateway stack needs WSO2's release bundle. See [AI gateways](../userguide/ai-gateways.md).

With a source install, `make smoke GATEWAY=kong` or `make smoke GATEWAY=agentgateway` starts a stack, checks search and token enforcement, and stops it.

## Stop

```bash
docker compose -f deploy/compose.yaml down
```

Add `-v` to also delete the Valkey volume. The `.cx/` folder on your machine is kept.
