<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/website/static/img/logo-dark.svg">
    <img src="docs/website/static/img/logo-light.svg" width="96" height="96" alt="Context Gateway logo">
  </picture>
  <h1>Context Gateway</h1>
  <p>Context your agents are allowed to see. Every result is cited, filtered to what the caller may read,<br>
  guardrailed and sized to a token budget.</p>
</div>

<p align="center">
  <img src="https://img.shields.io/badge/version-0.0.3-blue" alt="Version 0.0.3">
  <img src="https://img.shields.io/badge/python-3.11%2B-3776ab" alt="Python 3.11 or newer">
  <img src="https://img.shields.io/badge/MCP-streamable%20HTTP-black" alt="MCP over streamable HTTP">
  <img src="https://img.shields.io/badge/license-Apache%202.0-green" alt="Apache 2.0 license">
</p>

---

Context Gateway is a self-hosted server between your AI agents and your knowledge. Agents ask over MCP, REST or
A2A, directly or behind an AI gateway. It implements the Context Interface Specification (CXI, in `CXI.md`), a
vendor-neutral contract for serving context.

## Features

- **Isolation before ranking:** access is enforced inside every store query, so hidden documents never shape results.
- **Delegation as intersection:** an agent acting for a user sees only what both may read.
- **Limited tokens:** scopes restrict a token to search, read, write or admin.
- **Hybrid retrieval:** keyword and vector search with small int8 models, reranking, freshness and a knowledge graph.
- **Guardrails:** secrets and PII redaction, prompt-injection flags, per-space chains and a bundled OPA policy.
- **Audit you can check:** a hash-chained log, verified with `cx audit-verify`.
- **Memory and versions:** per-agent memory, and rollback to any space version.
- **Web console:** manage spaces, connectors, guardrails and tokens, and see why a caller can or cannot read a document.

## Quick start

The store is PostgreSQL and Qdrant. With Docker, one image carries the gateway, the console, Valkey, NATS and OPA:

```bash
docker run -p 8080:8080 \
  -e DB_DSN=postgresql://contextgw:***@pg.example.com:5432/contextgw \
  -e QDRANT_URL=https://qdrant.example.com:6333 \
  -e QDRANT_API_KEY=*** \
  -v data:/data \
  ghcr.io/context2/contextgw:0.0.3
```

Or try it with local PostgreSQL and Qdrant:

```bash
docker compose -f deploy/compose.yaml --profile local up --build -d
docker compose -f deploy/compose.yaml exec provider cx token me --group admins
```

Open `http://localhost:8080/console` and paste the token.

From source, with Python 3.11 or newer, and `DB_DSN` and `QDRANT_URL` set:

```bash
python3 -m venv .venv && .venv/bin/pip install -e ".[onnx,documents,tiktoken]"
make console                 # needs Node.js and pnpm
.venv/bin/cx serve           # REST, MCP, A2A and the console on :8080
```

## Search

The sample configuration has three spaces: `engineering`, `company` and `finance`.

```bash
TOKEN=$(.venv/bin/cx token dev-assistant --group engineering)
curl -s localhost:8080/cx/v1/search -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"query": "how do I roll back a deployment?"}'
```

This token reads `engineering` and `company`, never `finance`.

## Works with

| Area | Supported |
|---|---|
| Sources | Folders, uploads, SharePoint and OneDrive, Google Drive, S3 and compatible storage, GitHub (files, issues, pull requests and discussions), GitLab, Confluence, Jira Cloud, Notion, Slack public channels, Zendesk, ServiceNow, websites, JSON APIs |
| Storage | PostgreSQL + Qdrant |
| Identity and policy | Any OIDC provider's JWTs, space grants, document access lists, Open Policy Agent |
| Operations | One Docker image (linux/amd64, linux/arm64), Kubernetes, Valkey, NATS, OpenTelemetry |
| AI gateways | agentgateway, Kong, WSO2 AI Gateway |

Confluence, SharePoint, Google Drive, Zendesk and ServiceNow carry who may read each document from the source, and a
document whose permissions cannot be mapped is skipped rather than made public. For the other sources, everyone who can
read a space can read what is indexed into it, unless the connector sets an access list.

Only local folders and console uploads are part of cx. Every other connector is a marketplace module, installed from
the console's Marketplace page when you need it, so the core install stays small.

## Status

Version 0.0.3. APIs and configuration may change before 1.0. See `CHANGELOG.md` for what changed.

## Contributing

Issues and pull requests are welcome. Run `make test lint` before you open one. Report security problems privately, as
described in `SECURITY.md`.

## License

Apache License 2.0.
