---
title: Modules
---

Everything optional in Context Gateway is a marketplace module. This page covers writing one, the connector SDK it builds on, and building, checking and publishing modules. To install them, see [Optional modules](../installation/optional-modules.md).

## How a module is described

`modules/marketplace.toml` is the one description of every module. cx reads it to know each plugin's module, the console and the website catalogue read it for titles, and `make modules` builds from it.

```toml
[modules.sharepoint]
version = "0.1.0"
title = "SharePoint and OneDrive"
description = "Files from SharePoint and OneDrive through Microsoft Graph, keeping each file's permissions."
provides = { "connector:sharepoint" = "SharePointConnector" }

[modules.onnx]
version = "0.1.1"
title = "Small Models"
description = "The default embedder and reranker as int8 ONNX on the CPU."
provides = ["embedder:onnx", "reranker:onnx", "guardrail:injection-classifier"]
probe = "onnxruntime"
```

- A **code module** gives `provides` as a table of `"kind:name" = "Class"`. Its code is `marketplace/modules/<module>.py`, with hyphens in the module name read as underscores, and ships only in its wheel.
- A **feature module** gives `provides` as a list of plugins whose code is in cx, and `probe`, the import that shows its packages are installed. Its requirements are the optional extra of the same name in `pyproject.toml`.

## Write a connector module

1. Write `marketplace/modules/<module>.py` with a class that has a `name` and a `list_changes()` that yields `SourceDocument`s. Build on the SDK below.
2. Add the module to `modules/marketplace.toml` with `version = "0.1.0"`.
3. If it needs third-party packages, add an extra with the module's name to `pyproject.toml`.
4. Write tests. They import `cxmodules.<module>`, because `tests/conftest.py` maps that package name to `marketplace/modules`.
5. Run `python scripts/modules.py build` to record the build, and `python scripts/catalog.py` to update the website catalogue.

The registry picks the connector up from `marketplace.toml`: `cx.yaml` and the console accept its name, and a gateway without the module installed says which module to install. Each code module's wheel also registers its plugins as `cx.plugins` entry points (`connector.sharepoint = cxmodules.sharepoint:SharePointConnector`), so a gateway whose own `marketplace.toml` predates the module can still load it.

To try a connector from a checkout, run with `PYTHONPATH=marketplace`, or install its wheel from `dist/modules`.

## The connector SDK

Modules build on `cx.providers.base`. What its `__all__` lists is a stable API: changing it incompatibly means published modules need a new `requires_cx` range, and `tests/test_services/test_sdk.py` fails until that change is deliberate.

| Name | What it is |
|---|---|
| `HttpConnector` | Base class with `fetch(url)`, `fetch_json(url)` and `post(url, **kwargs)`. Each request has a timeout, bounded retries, the per-host circuit breaker and the egress guard. Credentials in `self.headers` go only to the connector's own hosts |
| `TokenConnector` | An `HttpConnector` whose bearer token comes from `_token()`, returning `(token, lifetime)`, fetched on first use and renewed a minute before it expires |
| `document(connector, document_id, name, body, content_type, url, updated=None, version=None, acl=None)` | A `SourceDocument`. `acl` defaults to the connector's `acl` option, then the space's readers. The hash covers `version` (or the content) and the access list, so a permission change re-indexes |
| `source_acl(grants, everyone=False)` | The access list copied from a source. Returns `None` when no grant could be mapped: skip that document, never make it public |
| `mapped_grants(mapping, *keys)` | The grants a user-given mapping gives the first matching key |
| `basic_auth(user, secret)` | An HTTP Basic `Authorization` header |
| `sha256(data)`, `iso(ts)`, `title(name)` | A hex digest, an ISO 8601 UTC timestamp, a title from a file name |
| `PUBLIC`, `TYPES` | The access list for everyone in the space, and content types by file extension |

A connector that copies permissions from its source must fail closed: when `source_acl` returns `None`, skip the document and log it.

## Build and check

```bash
python scripts/modules.py build    # build every module into dist/modules and record new versions
python scripts/modules.py check    # build without recording: fails when content changed under a recorded version
```

Builds are reproducible. Every module version's sha256 is recorded in `modules/marketplace-builds.json`, and the tests build every module and compare: changing a module's code, requirements, title or description without bumping its version fails the tests. Published versions are immutable, so this catches a forgotten bump before an upload would refuse it.

`make package-check`, also run in CI, builds the `cx` wheel and fails if it ships any module code, if the core install grows past its size or package budget, or if a connector loads without its module.

## Publish

```bash
export R2_ACCOUNT_ID=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... R2_BUCKET=cx-modules   # R2_PREFIX is optional
export MARKETPLACE_SIGNING_KEY="$(cat marketplace.key)"
make modules
```

`make modules` builds, then asks before uploading to Cloudflare R2. `UPLOAD=yes` or `UPLOAD=no` answers in advance, and `make modules-upload` uploads what was built. An upload:

- adds only versions the bucket does not have, and fails if a version exists with other content;
- locks each new version's dependencies: it resolves the module's requirements together with cx's own, for each platform in `marketplace.toml`, keeps the packages cx itself does not need, and pins each at its exact version with the sha256 of every file PyPI has for it. Versions published before locks existed are locked too;
- copies each module's title, description and plugins into the index, so gateways can show modules their own `marketplace.toml` does not know;
- signs the index with an expiry 30 days out. Upload again to renew it.

Create the signing key pair once, keep the private key secret and give gateways the public one:

```bash
openssl genpkey -algorithm ed25519 -out marketplace.key
openssl pkey -in marketplace.key -pubout -out marketplace.pub
```

Lock platforms are `[[defaults.platforms]]` entries: a wheel platform tag, a Python version, and the environment marker that selects it. Resolving uses binary wheels only, so a requirement with no wheel for a listed platform fails the upload rather than leaving that platform without a lock.

The bucket holds `index.json` and `index.json.sig`, wheels under `files/`, and a PEP 503 index under `simple/`. Serve it publicly and use that URL as `console.marketplace`.

## Mirror

`python scripts/modules.py mirror <marketplace url> <folder>` copies a marketplace for sites without internet access: the signed index unchanged, every wheel, the PEP 503 pages, and in `deps/` every file the locks allow, with a page linking them. See [Sites without internet access](../installation/optional-modules.md#sites-without-internet-access).
