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
  allow_install: true  # admins install and uninstall modules ; false turns it off
  marketplace: https://modules.example.com   # optional: install versioned modules from this bucket
  path: console/dist
  spaces_file: .cx/spaces.yaml       # console changes, in the data directory; values.yaml is never rewritten
  uploads_dir: .cx/uploads                   # uploaded files, a folder per space
  files_root: .                              # folder sources must be inside this folder
```

```bash
cx serve
cx token me --group admins                   # sign in with a token carrying an admin grant
```

Open `http://localhost:8080/console` and paste the token. The tab keeps it in session storage. See [Tokens](tokens.md). `make start` installs the core, builds the console, indexes and serves.

:::warning
Leave `allow_install` off unless you want admins to run `pip` on the host.
:::

The container image includes the console build, so `/console` is served from it.

For development, `cd console && pnpm install && pnpm dev` serves the UI on port 3000 and proxies `/cx` to `cx serve` on 8080.

To show the console with no gateway behind it, run it in demo mode: `cd console && VITE_DEMO=1 pnpm dev`, then open
`http://localhost:3000/console/`. It opens signed in as an admin, on sample spaces, agents, audit events, traces,
guardrails and modules; changes last until the page reloads. Only a build with `VITE_DEMO=1` includes the sample
data.

## Pages

| Page | What it does |
|---|---|
| Overview | Requests, denials and failures over time, recent activity, and the state of each service the gateway relies on |
| Connect | How agents connect (MCP, REST, AI Gateway, A2A), and agent tokens with their permissions |
| Playground | Search, or ask the language model, as yourself or as any agent, with its permissions and guardrails applied |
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

## Dependencies

The bottom of Overview shows each service the gateway relies on, in one row: PostgreSQL and Qdrant always, and Valkey, NATS, the blob bucket, a remote identity key set, the language model, the marketplace and docling-serve when they are configured. Every 15 seconds the gateway times one light check of each (a `SELECT 1`, a `PING`, a small `GET`, never a write) with a 5-second limit, all at once so one slow service never holds the rest. A service is **slow** when the median of its last three checks is over its usual limit, and **down** when the last check failed; hovering it shows where it is, its p95 and why. `GET /cx/v1/admin/console/dependencies` returns the same, with the last 40 checks of each. Targets are shown as host and port only, never credentials.

## Spaces and documents

See [Knowledge spaces](../userguide/spaces.md#manage-spaces-in-the-console), [uploads](../userguide/connectors.md#uploads) and [documents](../userguide/documents.md#delete-a-document).

## Models

`GET` and `PUT /cx/v1/admin/console/models`. Choices apply at once and are saved, except the embedding model, which applies after a restart (`POST /cx/v1/admin/console/restart`); stored space documents are then re-embedded. A change to indexing re-indexes every space. LLM-backed steps need a provider first.

## Guardrails and security

`PUT /cx/v1/admin/console/guardrails` saves the chain. `PUT /cx/v1/admin/console/guardrails/settings` edits identity (`issuer`, `audience`, `jwks`), admin grants (`admin`) and request limits (`rate_per_minute`, `tokens_per_day`, `rate_store`, `webhook_secret`). The space policy engine and its URL are shown, not changed.

- A change that would refuse the admin making it, by token or admin grant, is rejected.
- URLs with passwords, and secrets, are accepted only as `env:NAME` references.
- The console never shows `values.yaml`: it is the starting configuration.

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

Storage, NATS and OpenTelemetry are set in `values.yaml` and the deployment, not here.

## Quality

`POST /cx/v1/admin/console/evaluate` (`k`, `mode`) runs the golden set as each case's own principal, without spending agents' rate limits or quotas (`quality` extra). `POST /cx/v1/admin/console/conformance` runs the conformance kit over HTTP as the signed-in admin (`conformance` extra); with a local key set it mints a token that may read nothing for the isolation checks.

## Live updates and sync

`GET /cx/v1/admin/console/events` is a server-sent event stream: a `changed` event follows every write and finished sync. Syncs run on schedule, on webhooks and on demand (`POST /cx/v1/admin/console/sync`: one space or all, optionally `force`).

## Access

Enter a document ID, an agent, its groups and optionally the user it acts for. The page shows, for each space holding the document, whether that caller can read it and why not.

## Agents

`GET /cx/v1/admin/console/agents` lists agents; `POST /cx/v1/admin/console/memories/forget` takes `memory_id`, or `agent` and optionally `user`.

## Modules

`GET /cx/v1/admin/console/modules` lists every plugin and every marketplace module: the version installed, the newest that fits this gateway, where it is in use, and whether it is blocked. `POST .../modules/install` (`extra`, optional `version`), `POST .../modules/update` and `POST .../modules/uninstall` (`extra`) change them, only when `allow_install` is true and only from the configured marketplace.

In the image, modules installed from the console go to `/data/python` (`PYTHONUSERBASE`, `pip --user`), so they survive restarts and work with a read-only root filesystem. Modules baked in at build time (`--build-arg CONTEXTGW_MODULES=...`) stay in the image and cannot be uninstalled from the console.

Installs check the index signature and expiry, the wheel's sha256 and the dependency lock's hashes. Uninstalling is refused while the module is in use. A result with `restart_required` means a feature module's packages were already loaded; the page then offers a restart. See [Optional modules](../installation/optional-modules.md), and [Modules](../developers/modules.md) to publish your own.

Every console endpoint (`/cx/v1/admin/console/...`) needs an admin grant. Operations are audited like any other. `/console` and `/console/` both open the UI.

## Playground

The Playground runs as you, or as any agent that has a working token (or a grant in a space). Pick **Run as**, and optionally **Acting for user**: the run then sees only what that agent, and that user, may read, with the groups and permissions its newest token carries. A token whose permissions leave out search or augment is refused, as it would be for the agent.

- **Search** takes the same options as the `search` tool: spaces, mode and number of results. The last few queries are kept for the session.
- **Ask the model** chats with the language model provider (`llm.upstream`, set on the Models page). The model gets what `augment` would add for that agent: context from the spaces it may read, and its memories. Which model it uses, and the instructions, temperature, maximum tokens, knowledge, memories and number of sources, are set on the **Models** page (Language model and Playground): pick any model the provider lists or type another. The tab shows that setup in one line, and each answer shows its sources and the exact prompt that was sent. **Copy as cURL** gives the matching `/v1/chat/completions` request.

A run is audited as the admin (`console_playground_search`, `console_playground_ask`) and is never charged to the agent's rate limit or token quota. Admin endpoints: `GET /cx/v1/admin/console/playground` (agents and models), `POST .../playground/search` and `POST .../playground/ask`.
