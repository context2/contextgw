---
title: Installation overview
---

Context Gateway is a Python application. It needs PostgreSQL and Qdrant, both external. Other components are opt-in.

## Choose a method

| Method | What you get | Use it for |
|---|---|---|
| [From source](from-source.md) | The `cx` command in a virtual environment, optional console | Development and single-host setups |
| [Docker Compose](docker-compose.md) | The image, with local PostgreSQL and Qdrant under a profile | Trying the full stack on one machine |
| [Kubernetes](kubernetes.md) | A Kustomize spec in namespace `contextgw` | A starting point for a cluster. It has not been proven on a real cluster |

## Requirements

| Need | Required for |
|---|---|
| PostgreSQL and Qdrant | Every method |
| Python 3.11 or newer | Running from source |
| Node.js and pnpm | Building the web console |
| Docker with Compose | The Compose and gateway stacks |
| `kubectl` and a cluster with a ReadWriteMany StorageClass | Kubernetes |
| Outbound HTTPS | Downloading packages, and the ONNX models on first start |

## The image

`ghcr.io/context2/contextgw:<version>` is one self-contained image, tagged with the version (for example `0.7.8`), the minor (`0.7`) and `latest`, for `linux/amd64` and `linux/arm64`.

- It runs the gateway plus Valkey, NATS, Open Policy Agent and, when `OTLP_ENDPOINT` is set, the OpenTelemetry Collector. Those listen on `127.0.0.1` only and are started by an entrypoint under `tini`. If any process exits, the container exits with its code, so the orchestrator restarts it.
- It runs as non-root uid 10001 and works with a read-only root filesystem. It writes only to `/data` and `/tmp`.
- It listens on port 8080. Container arguments are passed to `cx` (default `serve`).
- `VALKEY_URL=valkey://127.0.0.1:6379`, `NATS_URL=nats://127.0.0.1:4222` and `OPA_URL=http://127.0.0.1:8181/v1/data/contextgw/allow` are set. Override each to use an external service.
- The policies from `deploy/opa` are at `/etc/contextgw/opa`. Mount your own over it to change them.
- The configuration is `/app/values.yaml`. Mount your own over it, or mount it elsewhere and set `GATEWAY_VALUES` to it, or set `GATEWAY_VALUES` to the text of the file itself. See [Your own values.yaml](#your-own-valuesyaml).
- `DATA_DIR=/data`. It holds files only: uploads, the audit log, console settings, signing keys, installed modules (`/data/python`) and model caches.

```bash
docker run -d --name contextgw -p 8080:8080 \
  -e DB_DSN='postgresql://contextgw:***@pg.example.com:5432/contextgw?sslmode=require' \
  -e QDRANT_URL=https://qdrant.example.com:6333 \
  -e QDRANT_API_KEY=*** \
  -e BLOB_URL=https://<account-id>.r2.cloudflarestorage.com/<bucket> \
  -e BLOB_ACCESS_KEY=*** \
  -e BLOB_SECRET_KEY=*** \
  ghcr.io/context2/contextgw:latest
```

To listen on another port, set `PORT` and publish that port: `-e PORT=80 -p 80:80`. Docker lets the image's unprivileged user bind any port inside the container.

The first start downloads the default models into `/data`, so the port answers after a minute or two. Then open
`http://localhost:8080/console` and sign in with a single-use link:

```bash
docker exec contextgw cx console-link
```

Optional variables:

| Variable | Meaning |
|---|---|
| `BLOB_URL`, `BLOB_ACCESS_KEY`, `BLOB_SECRET_KEY` | Keep `/data` in an S3-compatible bucket instead of a volume. See [Data in a bucket](#data-in-a-bucket) |
| `OTLP_ENDPOINT` | Forward traces through the bundled OpenTelemetry Collector. See [Observability](../administrator/observability.md) |
| `QDRANT_COLLECTION` | Qdrant collection, default `contextgw` |

Liveness is `/cx/v1/health/live`; readiness is `/cx/v1/health/ready`, which answers 503 while PostgreSQL or Qdrant is unreachable.

## Your own values.yaml

The image's `values.yaml` sets only the sample spaces. To use your own, mount it over it:

```bash
docker run -d --name contextgw -p 8080:8080 \
  -e DB_DSN=... -e QDRANT_URL=... -e QDRANT_API_KEY=... \
  -v "$PWD/values.yaml:/app/values.yaml:ro" \
  ghcr.io/context2/contextgw:latest
```

Or mount it elsewhere and set `GATEWAY_VALUES`: `-v "$PWD/values.yaml:/config/values.yaml:ro" -e GATEWAY_VALUES=/config/values.yaml`.

- Relative paths resolve beside the file. If nothing exists there, the same path under `/app` is used, so you do not need to make them absolute.
- Keys you leave out take their [defaults](../reference/configuration.md). `VALKEY_URL`, `NATS_URL`, `OPA_URL` and `OTLP_ENDPOINT` still apply unless the file sets those keys.

## Data in a bucket

With `BLOB_URL` set, the image keeps its data in an S3-compatible bucket: Amazon S3, Cloudflare R2, MinIO or Google
Cloud Storage. No volume is needed.

| Variable | Meaning |
|---|---|
| `BLOB_URL` | `https://<endpoint>/<bucket>`, for example `https://<account-id>.r2.cloudflarestorage.com/contextgw-data` or `https://s3.ap-southeast-1.amazonaws.com/contextgw-data` |
| `BLOB_ACCESS_KEY`, `BLOB_SECRET_KEY` | A key with read and write access to that bucket only |
| `BLOB_REGION` | The signing region. Default: taken from an Amazon S3 URL, else `auto` |

In the bucket:

```text
contextgw/
  data/      uploads, the audit log, console settings and signing keys
  modules/   modules installed from the console
```

At start, the container copies `contextgw/` into `/data`, then copies each change back within five seconds and once
more when it stops. Model caches stay local and download again on a new container. Keep the bucket private: it
holds your documents and the keys that sign tokens.

Run one replica per bucket. Replicas sharing a bucket overwrite each other's files, such as the audit log.

## Ports

| Port | Service |
|---|---|
| 8080 | `cx`: REST (`/cx/v1`), MCP (`/mcp`), A2A (`/a2a`) and the console (`/console`) |

## Before production

- The gateway signs its own tokens, and anyone who can read its key set can mint them. Keep the key in a secret and share it between replicas. Set up [single sign-on](../administrator/console.md#sign-in) for people. See [Identity](../administrator/identity-provider.md).
- Provide PostgreSQL and Qdrant. See [Storage](../administrator/storage.md).
- Review guardrails and limits. See [Guardrails](../administrator/guardrails.md) and [Limits](../administrator/limits.md).

Context Gateway is before 1.0, so APIs and configuration may change.
