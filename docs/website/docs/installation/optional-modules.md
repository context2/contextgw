---
title: Optional modules
---

The core runs on its own and stays small. Other features are enabled by installing a module and, for most of them, naming a plugin in `cx.yaml`. Anything not configured is not loaded.

There are two kinds of module. Feature modules add third-party packages that code already in cx uses. Connector modules carry their own code, which is not part of cx at all, and are installed only from a marketplace.

## Available modules

| Extra | Adds | Enable with |
|---|---|---|
| `onnx` | Small int8 embedder (bge-small, about 34 MB) and reranker (MiniLM, about 23 MB) on CPU. Also needed by `injection-classifier` | Automatic with `pipeline.embedder: auto` and `reranker: auto` |
| `vector` | Sentence-transformers embeddings and a cross-encoder reranker | `pipeline.embedder: <model id>`, `pipeline.reranker: cross-encoder` |
| `train` | Embedding fine-tuning with `cx train` (includes `vector`) | Run `cx train` |
| `documents` | PDF and Word text, no models | Default parsers for PDF and Word |
| `docling` | Layout-aware parsing in process | `pipeline.parsers` |
| `tiktoken` | Exact token counts | Automatic with `pipeline.tokenizer: auto` |
| `postgres` | PostgreSQL with pgvector | `storage.backend: postgres`, `storage.dsn` |
| `qdrant` | Qdrant store | `storage.backend: qdrant`, `storage.url` |
| `nats` | NATS ingest and audit events | `events.nats` |
| `multilingual` | Snowball stemming | `pipeline.analyzer: snowball:<language>` |
| `presidio` | PII detection with Microsoft Presidio | `presidio-pii` in `pipeline.guardrails` |
| `quality` | Metrics for `cx eval` and `cx train` | Run `cx eval` |
| `conformance` | `cx conformance` against any context provider | Run `cx conformance` |

## Connector modules

Local folders and console uploads are built in. Each other connector is its own module: `github` (files, issues, pull requests and discussions), `confluence`, `gitlab`, `jira`, `notion`, `slack`, `sitemap`, `json-api` (the `json` connector, which also installs `jsonpath-ng`), `sharepoint`, `google-drive`, `s3`, `zendesk` and `servicenow`. See [Connectors](../userguide/connectors.md) for each one's options.

Connector modules have no pip extra and are not on PyPI. Install them from the console with a marketplace configured, or with pip from the marketplace's index.

The `valkey` and `otel` extras still resolve but install nothing: both clients are part of the core. `all` includes every extra in the table except `docling` and `presidio`.

Without `onnx`, `embedder: auto` gives keyword search only and `reranker: auto` turns reranking off.

## Install with pip

From a source checkout:

```bash
.venv/bin/pip install -e ".[onnx,documents,tiktoken]"
.venv/bin/pip install -e ".[postgres]"
```

Restart `cx serve` afterwards. To confirm vector search is on:

```bash
TOKEN=$(.venv/bin/cx token dev-assistant)
curl -s localhost:8080/cx/v1/capabilities -H "Authorization: Bearer $TOKEN"
```

With an embedder, `search.modes` is `["keyword","vector","hybrid"]`. Without one it is `["keyword"]`.

## PDF and Word files in a folder

A space's `path:` picks up only `.md`, `.txt`, `.html` and `.csv` files. To index PDF or Word files from a folder, add a `files` connector with patterns:

```yaml
spaces:
  handbook:
    read: ["*"]
    connectors:
      - {type: files, path: knowledge/handbook, patterns: ["**/*.pdf", "**/*.docx"]}
```

Files uploaded in the console need no patterns.

## Install from the console

The **Modules** page lists the optional modules and whether each is installed and in use. Installing needs:

```yaml
console:
  enabled: true
  allow_install: true
```

Without a marketplace, the console runs `pip install` in the server's environment with only the requirements a feature module's extra declares; connector modules need a marketplace. `allow_install` is `false` by default. It does not work on the Kubernetes spec, whose root filesystem is read-only.

## Install from a marketplace

A marketplace is a public bucket of versioned module wheels named `cx-module-<name>`. Set its URL:

```yaml
console:
  marketplace: https://modules.example.com    # replace with your own bucket URL
  marketplace_key: env:MARKETPLACE_PUBLIC_KEY  # the PEM public key that signs the index
```

The console then reads the bucket's `index.json`, picks the newest version whose `requires_cx` range fits your gateway, checks the wheel's sha256 against the index and installs it.

Without the console, use pip against the bucket's index:

```bash
.venv/bin/pip install --extra-index-url https://modules.example.com/simple cx-module-qdrant==0.1.0
```

A feature module's wheel holds no code: its dependencies are the extra's requirements, which pip fetches from PyPI. A connector module's wheel holds the connector's code, as `cxmodules/<name>.py`, plus any requirements it has.

## Publish your own marketplace

`modules/marketplace.toml` lists the modules and their versions. All are at `0.1.0` and require `cx >=0.0.7,<0.1`.

```bash
export R2_ACCOUNT_ID=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... R2_BUCKET=cx-modules   # R2_PREFIX is optional
make modules
```

`make modules` builds wheels into `dist/modules`, then asks before uploading to Cloudflare R2. `UPLOAD=yes` or `UPLOAD=no` answers in advance, and `make modules-upload` uploads what was built.

The index must be signed. Create a key pair once, keep the private key secret and give gateways the public one:

```bash
openssl genpkey -algorithm ed25519 -out marketplace.key
openssl pkey -in marketplace.key -pubout -out marketplace.pub
export MARKETPLACE_SIGNING_KEY="$(cat marketplace.key)"   # before make modules
```

A signed index expires after 30 days. Run `make modules-upload` again to renew it.

Published versions are immutable. If a module's requirements or code change, bump its version in `modules/marketplace.toml`. Serve the bucket publicly and use that URL as `console.marketplace`.

## Third-party plugins

Every plugin slot also accepts an importable `package.module:Class`. See [Plugins](../developers/plugins.md).
