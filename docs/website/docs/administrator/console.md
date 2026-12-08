---
title: Web console
---

The console is an optional module with an admin web UI at `/console`, built with React and WSO2's Oxygen UI.

## Build and enable

```bash
make console                                  # builds into console/dist (needs Node and pnpm)
```

```yaml
console:
  enabled: true        # serve /console and its admin endpoints
  allow_install: false # let admins install optional modules; runs pip on this host
  marketplace: https://modules.example.com   # optional: install versioned modules from this bucket
  path: console/dist
  spaces_file: .cx/console-spaces.yaml       # console changes; cx.yaml is never rewritten
  uploads_dir: .cx/uploads                   # uploaded files, a folder per space
  files_root: .                              # folder sources must be inside this folder
```

```bash
cx serve
cx token console-admin --group admins        # sign in with a token carrying an admin grant
```

Open `http://localhost:8080/console` and paste the token. The tab keeps it in session storage. See [Tokens](tokens.md). `make start` installs the core, builds the console, indexes and serves.

:::warning
Leave `allow_install` off unless you want admins to run `pip` on the host.
:::

The container image does not include the console build, so `/console` is not served from it.

For development, `cd console && pnpm install && pnpm dev` serves the UI on port 3000 and proxies `/cx` to `cx serve` on 8080.

## Pages

| Page | What it does |
|---|---|
| Overview | Spaces, guardrails, modules and recent activity |
| Connect | How agents connect (MCP, REST, AI gateway, A2A), and agent tokens |
| Playground | Search as the signed-in principal, permissions and guardrails applied |
| Spaces | Documents, data sources, access, snapshot, rollback and resume, sync or re-index. Updates live |
| Tables | CSV tables you may read, queried with SQL or in words |
| Graph | Documents, sections, entities and links as you may see them |
| Quality | Golden-set evaluation (recall, MRR, hit@1, leaks) and the conformance kit |
| Guardrails | Chain order and settings, identity, authorization and limits, and a try-it box |
| Agents | Agents seen calling, daily token use, and their memories by user |
| Audit log | Recent records, filtered by agent or operation |
| Marketplace | Stores, connectors, parsers, guardrails, models and extensions, and installable modules |
| Models | LLM provider, embedder, reranker, tokenizer, enrichment, parsing, rewriter and memory |
| Runtime | Result limits, cache, background sync, keyword language, freshness, memory, versions, golden set |
| Settings | Health, version, addresses, issued tokens and your session |

## Spaces and documents

See [Knowledge spaces](../userguide/spaces.md#manage-spaces-in-the-console), [uploads](../userguide/connectors.md#uploads) and [documents](../userguide/documents.md#delete-a-document).

## Models

`GET` and `PUT /cx/v1/admin/console/models`. Choices apply at once and are saved, except the embedding model, which applies after a restart (`POST /cx/v1/admin/console/restart`); stored space documents are then re-embedded. A change to indexing re-indexes every space. LLM-backed steps need a provider first.

## Guardrails and security

`PUT /cx/v1/admin/console/guardrails` saves the chain. `PUT /cx/v1/admin/console/guardrails/settings` edits identity (`issuer`, `audience`, `jwks`), admin grants (`admin`) and request limits (`rate_per_minute`, `tokens_per_day`, `rate_store`, `webhook_secret`). The space policy engine and its URL are shown, not changed.

- A change that would refuse the admin making it, by token or admin grant, is rejected.
- URLs with passwords, and secrets, are accepted only as `env:NAME` references.
- The console never shows `cx.yaml`: it is the starting configuration.

## Runtime

`GET` and `PUT /cx/v1/admin/console/runtime`. Settings are saved to `spaces_file`, apply at once and replace the starting ones at startup.

| Setting | Range |
|---|---|
| `max_top_k`, `default_top_k` | 1 to 500; default not above maximum |
| `cache_ttl` | 0 to 86400 seconds |
| `sync_interval` | 0, or 10 to 604800 seconds |
| `analyzer` | `english`, `simple`, `snowball:<language>`; a change re-indexes |
| `freshness_half_life_days`, `freshness_weight` | 0 or more; weight 0 to 1 |
| `memory_scope`, `memory_ttl_days` | `agent` or `user`; 0 or more |
| `versions_keep` | 0 to 100 |
| `golden` | A golden set file on the host |

Storage, NATS and OpenTelemetry are set in `cx.yaml` and the deployment, not here.

## Quality

`POST /cx/v1/admin/console/evaluate` (`k`, `mode`) runs the golden set as each case's own principal, without spending agents' rate limits or quotas (`quality` extra). `POST /cx/v1/admin/console/conformance` runs the conformance kit over HTTP as the signed-in admin (`conformance` extra); with a local key set it mints a token that may read nothing for the isolation checks.

## Live updates and sync

`GET /cx/v1/admin/console/events` is a server-sent event stream: a `changed` event follows every write and finished sync. Syncs run on schedule, on webhooks and on demand (`POST /cx/v1/admin/console/sync`: one space or all, optionally `force`).

## Access

Enter a document ID, an agent, its groups and optionally the user it acts for. The page shows, for each space holding the document, whether that caller can read it and why not.

## Agents

`GET /cx/v1/admin/console/agents` lists agents; `POST /cx/v1/admin/console/memories/forget` takes `memory_id`, or `agent` and optionally `user`.

## Modules

`GET /cx/v1/admin/console/modules` and `POST /cx/v1/admin/console/modules/install`. Installing runs `pip install` with only the requirements an extra declares, never an arbitrary package, and only when `allow_install` is true. See [Optional modules](../installation/optional-modules.md).

With `marketplace` set, a module installs as the `cx-module-<name>` wheel published there. The console reads the bucket's `index.json`, requires a valid signature from `marketplace_key` and an unexpired index, picks the newest version whose `requires_cx` range fits (or the requested `version`), downloads the wheel, checks its sha256 against the index and only then runs pip. The page shows installed and newest versions and offers updates.

### Publish marketplace modules

`make modules` builds one wheel per module in `modules/marketplace.toml` into `dist/modules`, then asks before uploading to Cloudflare R2. `UPLOAD=yes` or `UPLOAD=no` answers for it; `make modules-upload` uploads what was built.

```bash
export R2_ACCOUNT_ID=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... R2_BUCKET=cx-modules  # R2_PREFIX is optional
make modules
```

- A module wheel has no code. Its dependencies are the extra's requirements from `pyproject.toml`, so pip fetches them from PyPI.
- Builds are reproducible: unchanged requirements give the same sha256.
- Published versions are immutable. An upload adds only versions the bucket lacks, and fails if a version exists with other content. Change requirements, then bump the version in `modules/marketplace.toml`.
- The bucket holds `index.json` (each version's sha256, size, requirements, `requires_cx` and publish time), wheels under `files/`, and a PEP 503 index under `simple/`.
- Serve it publicly through a custom domain or an `r2.dev` URL, and set that as `console.marketplace`.

A server without the console can install directly:

```bash
pip install --extra-index-url https://modules.example.com/simple cx-module-vector==0.1.0
```

Every console endpoint (`/cx/v1/admin/console/...`) needs an admin grant. Operations are audited like any other. `/console` and `/console/` both open the UI.
