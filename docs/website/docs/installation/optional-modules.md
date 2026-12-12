---
title: Optional modules
---

The core runs on its own and stays small: local folders, console uploads, the PostgreSQL and Qdrant store, keyword search, the built-in guardrails, grants and the console need nothing else. Everything optional is a module you install from a marketplace when a gateway needs it, then turn on in `values.yaml`. Anything not configured is not loaded.

There are two kinds of module:

- **Connector modules** carry their own code, which is not part of cx at all. Without the module, the connector does not exist on that gateway.
- **Feature modules** add the third-party packages that code in cx needs, such as ONNX Runtime for the small models.

## Available modules

| Module | Adds | Enable with |
|---|---|---|
| `onnx` | Small int8 embedder (bge-small, about 34 MB) and reranker (MiniLM, about 23 MB) on CPU. Also needed by `injection-classifier` | Automatic with `pipeline.embedder: auto` and `reranker: auto` |
| `vector` | Sentence-transformers embeddings and a cross-encoder reranker | `pipeline.embedder: <model id>`, `pipeline.reranker: cross-encoder` |
| `train` | Embedding fine-tuning with `cx train` | Run `cx train` |
| `documents` | PDF and Word text, no models | Default parsers for PDF and Word |
| `docling` | Layout-aware parsing in process | `pipeline.parsers` |
| `tiktoken` | Exact token counts | Automatic with `pipeline.tokenizer: auto` |
| `nats` | NATS ingest and audit events | `events.nats` |
| `multilingual` | Snowball stemming | `pipeline.analyzer: snowball:<language>` |
| `presidio` | PII detection with Microsoft Presidio | `presidio-pii` in `pipeline.guardrails` |
| `quality` | Metrics for `cx eval` and `cx train` | Run `cx eval` |
| `conformance` | `cx conformance` against any context provider | Run `cx conformance` |
| `github`, `confluence`, `gitlab`, `jira`, `notion`, `slack`, `sitemap`, `json-api`, `sharepoint`, `google-drive`, `s3`, `zendesk`, `servicenow` | One connector each (`github` has two, `json-api` is the `json` connector) | A space's `connectors`. See [Connectors](../userguide/connectors.md) |

Without `onnx`, `embedder: auto` gives keyword search only and `reranker: auto` turns reranking off.

The PostgreSQL driver and the Qdrant client are part of the base install, so there are no `postgres` or `qdrant` modules. The `contextgw[postgres]` and `contextgw[qdrant]` extras still resolve but are empty.

## Where modules come from

The image carries every module, built and locked when the image was built, so the console and `cx module` install them
with nothing to set up. Each module's dependencies install from PyPI at the exact versions and hashes locked then.

Outside the image, modules cannot be installed from the console or `cx module`; install a module's package with pip.

## Install, update and uninstall

In the console, the **Marketplace** page lists every module with the version installed, the newest one that fits this gateway, and where it is in use. Installing, updating and uninstalling there is on by default; `console.allow_install: false` turns it off.

In the image, modules installed from the console go to `/data/python` (`PYTHONUSERBASE`, `pip --user`), so they survive restarts and work with a read-only root filesystem. Modules baked in at build time stay in the image and cannot be uninstalled from the console.

From the command line, `cx module` does the same with the same checks:

```bash
cx module list                      # version installed, newest that fits, and where each is used
cx module install sharepoint        # the newest version that fits; --version 0.1.0 for another
cx module update sharepoint
cx module uninstall sharepoint
```

- **Install** downloads the module's wheel, checks it against the sha256 in the image's index, and installs it with its dependencies.
- **Update** installs the newest version whose `requires_contextgw` range fits this gateway. A connector module's new code is used from the next sync; a feature module whose packages were already loaded asks for a restart, and the console offers one.
- **Uninstall** is refused while anything uses the module, and says what: "in use: space finance" or "embedder onnx". Otherwise it removes the module and the packages only it installed. Packages another module or cx itself needs stay.

A space whose connector module is missing keeps serving what it already indexed. Its sync status names the module (`not_installed`), and the console shows the space as needing a module, with a button to install it.

## Pinned dependencies

Each version in the image's index carries a lock: every package it needs, at an exact version, with the sha256 of every file PyPI has for that version, resolved for each platform in `modules/marketplace.toml`. Modules install from it with `pip --require-hashes --no-deps`, so a package changed on PyPI after publication cannot be installed, even under a version number the lock names. Locks never include packages cx itself depends on, so a module never changes the gateway's own dependencies.

A module is refused when:

- its lock does not cover this gateway's platform;
- it pins a package at a different version than an installed module does (the error names both).

Versions published before locks existed get one at the next upload. Until then they install their requirements as ranges from PyPI, and the result says `"pinned": false`.

## Compatibility at startup

Each module declares the Context Gateway versions it works with (`requires_contextgw`). The check runs at install, and again every time the gateway starts. After a cx upgrade, a module the new version does not fit is blocked: its code is not loaded. The gateway then updates it at startup to the newest version that fits, from the modules the image ships. If it still cannot be updated (no fitting version, no network, a read-only disk), the gateway starts anyway: a blocked embedder means keyword search only, a blocked reranker means no reranking, exact token counts fall back to approximate ones, and files a blocked parser reads keep their last indexed copy. The log and the console say which module is blocked and why; updating it restores everything. A blocked guardrail still stops the start, so protection is never dropped silently.

## Bake modules into an image

To ship modules with the image, or where nothing can be installed at runtime, install them when the image is built:

```bash
docker build -t contextgw:local --build-arg CONTEXTGW_MODULES="sharepoint,s3" .
```

Each one is installed with `cx module install` from the modules built into the image, so the same sha256, version and
lock checks apply.

## Trust model

A module's code runs inside the gateway, with the gateway's access to your stores, tokens and sources. The modules an image holds were built and locked when the image was built.

- A wheel must match the sha256 the image's index gives, and its dependencies the hashes of its lock.
- Installing needs an admin and `console.allow_install`, or shell access for `cx module`.
- To add a module of your own, build it into an image or install its package with pip, after you have reviewed it.
