---
title: Installation overview
---

Context Gateway (`cx`) is a Python application. It runs on its own with SQLite and no other services. Other components are opt-in.

## Choose a method

| Method | What you get | Use it for |
|---|---|---|
| [From source](from-source.md) | The `cx` command in a virtual environment, SQLite store, optional console | Development and single-host setups |
| [Docker Compose](docker-compose.md) | `cx` with Valkey, Open Policy Agent, an OpenTelemetry Collector and Jaeger | Trying the full stack on one machine |
| [Kubernetes](kubernetes.md) | A Kustomize spec in namespace `cx-system` | A starting point for a cluster. It has not been proven on a real cluster |

## Requirements

| Need | Required for |
|---|---|
| Python 3.11 or newer | Running from source |
| Node.js and pnpm | Building the web console |
| Docker with Compose | The Compose and gateway stacks |
| `kubectl` and a cluster with a default StorageClass | Kubernetes |
| Outbound HTTPS | Downloading packages, and the ONNX models on first start |

:::caution
The container image does not include the web console build. The Compose and Kubernetes deployments therefore do not serve `/console`. To use the console, run from source and build it with `make console`.
:::

## Ports

| Port | Service |
|---|---|
| 8080 | `cx`: REST (`/cx/v1`), MCP (`/mcp`), A2A (`/a2a`) and the console (`/console`) |
| 16686 | Jaeger trace UI (Compose and Kubernetes) |

## Before production

- Point `identity` in `cx.yaml` at your identity provider. The default is a local development key set, and anyone who can read it can mint tokens. See [Identity provider](../administrator/identity-provider.md).
- Choose a store. See [Storage](../administrator/storage.md).
- Review guardrails and limits. See [Guardrails](../administrator/guardrails.md) and [Limits](../administrator/limits.md).

Context Gateway is at version 0.0.8. APIs and configuration may change before 1.0.
