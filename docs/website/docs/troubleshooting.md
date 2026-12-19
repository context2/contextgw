---
title: Troubleshooting
---

Errors are RFC 9457 problem details with a `code` and a `request_id`. Use the `request_id` to find the matching audit record in `storage.audit` (default `.contextgw/audit.jsonl`). The full list is in [Flags and errors](reference/flags-and-errors.md).

## First checks

```bash
curl -s localhost:8080/cx/v1/health                                   # status, version, component states
curl -s localhost:8080/cx/v1/capabilities -H "Authorization: Bearer $TOKEN"   # available search modes
curl -s localhost:8080/cx/v1/spaces -H "Authorization: Bearer $TOKEN"         # what this token can read
curl -s localhost:8080/cx/v1/admin/status -H "Authorization: Bearer $ADMIN"   # sync status per space
```

## Authentication (`unauthenticated`, 401)

| Message contains | Cause and fix |
|---|---|
| `missing bearer token` | Send `Authorization: Bearer <token>`. Check that a proxy or gateway forwards the header |
| `unknown token` | The token was not issued by this gateway, or its registry was lost. Issue a new one |
| `token expired` or `Signature has expired` | Issue a new token. `cx token` defaults to one hour; pass `--ttl` |
| `wrong audience or issuer`, or an audience or issuer error | The gateway accepts only its own tokens (audience `cx`, issuer `contextgw` or `identity.resource`) |
| `no key for kid` or a signature error | The JWT was signed by another key set. Check which data directory (`DATA_DIR`, default `.contextgw`) minted it |
| `token revoked` | Issue a new token |
| `malformed ... claim` | `sub` must be a non-empty string; `groups` and `roles` lists of strings; `act` an object with `sub` |

`cx token` issues a short opaque token (`cx_...`). Pass `--jwt` for a signed JWT, which AI gateways that verify signatures need. `identity.issuer`, `audience`, `jwks` and `provider` are no longer settings and stop startup if present.

## Access

### A delegated token sees less than expected

With `--act`, the agent side must match `agent:<name>` or `*`, and the user side must match `user:<name>`, one of the token's groups or roles, or `*`. A space granting only a group is closed to delegated agents. See [Delegation](core-concepts/identity-and-access.md#delegation-is-an-intersection).

### `forbidden`: space is not accessible

The space is unknown, or you may not read it; both give the same answer. Compare the token's claims with the space's `read` grants. `is not writable` means the token lacks `read` or `write` on the space.

### `forbidden`: admin access required

The token must carry the role `admin`. A person's role under single sign-on comes only from the provider; a role the provider changes applies at the next sign-in:

```bash
.venv/bin/cx token me --role admin
```

### Everything is denied

If `OPA_URL` is set, OPA fails closed. Check that OPA is reachable, that the URL points to the decision (the image uses `http://127.0.0.1:8181/v1/data/contextgw/allow`), and that the agent is not in `blocked_agents`. The policy decisions appear in the audit record under `policy`.

## Search

| Symptom | Cause and fix |
|---|---|
| Empty results | Check `list_spaces` and `document_count`; check document access lists; check the sync status; check `filters` |
| `mode 'vector' is not supported` | No embedder is loaded. Install the `onnx` or `vector` extra and check that `pipeline.embedder` is not `null` (default `auto`) |
| `query has no searchable terms` | A keyword query needs at least one word |
| `invalid_request` on filters | Only `source` and `updated_after` exist; `updated_after` needs a time zone |
| Results are `truncated` | Raise `token_budget` or lower `top_k` |
| Text shows `[REDACTED]` | A guardrail removed it; check the result's `flags` |

## Ingestion and sync

| Symptom | Cause and fix |
|---|---|
| An MCP call times out | The tool deadline is `limits.mcp_tool_timeout`; retry with a smaller `top_k` or `token_budget`. Raise the client's own timeout too, such as `MCP_TIMEOUT` and `MCP_TOOL_TIMEOUT` in Claude Code |
| A change does not appear | Wait for `pipeline.sync_interval`, run `POST /cx/v1/admin/sync`, or run `cx reindex` |
| Space never updates | It may be pinned after a rollback. Run `cx resume <space>` |
| `connector ... failed for space ...` in the log | Fix the source credentials or path. No new version is activated and nothing is deleted from that source |
| A folder source fails | The folder does not exist. Relative paths resolve against the config file's directory |
| `no parser for ...` | The content type has no parser; see [Optional modules](installation/optional-modules.md) |
| PDF or Word files are ignored in a folder | A space's `path` picks up `.md`, `.txt`, `.html` and `.csv` only. Add a `files` connector with `patterns`, or upload them in the console. See [Connectors](userguide/connectors.md) |
| `has no text layer` | The PDF is a scan. Use `docling-serve` with OCR |
| Status lists `unparsed` documents | The parser failed; the last indexed copy is kept |
| Status lists `quarantined` documents | Chunks were flagged as prompt injection with `ingest_on_flag: quarantine` |
| No tables listed | Tables come from CSV files in a space's `path` folder that you may read |
| `invalid webhook signature` | Check `pipeline.webhook_secret`, the space id, and the clock (Standard Webhooks allows 5 minutes) |

## Configuration

### Edits to `values.yaml` seem ignored

Settings changed in the console are saved in the data directory (spaces in `.contextgw/spaces.yaml`) and replace the starting values: spaces, guardrail chain, identity, limits, models and runtime settings. Change them in the console, or reset the space there.

### An `env:` value has no effect

`env:NAME` reads the environment of the `cx` process. An unset variable leaves the setting empty. For example, without `OPA_URL` only space grants apply.

## Startup and installation

| Symptom | Cause and fix |
|---|---|
| Exits with `set DB_DSN: the store needs PostgreSQL with pgvector` | Set `DB_DSN` (or `storage.dsn`) |
| Startup fails with `the database has no pgvector extension` | Run `CREATE EXTENSION vector` in the database as a user who may, or use PostgreSQL with pgvector |
| Startup fails on the vector size | The `content` table holds vectors for another embedder. Start with the console enabled, which drops them and embeds every chunk again, or restore the earlier embedder |
| Health shows `postgres` not `ok` | Check that the database is reachable from the gateway, and the DSN |
| First start is slow, or model download fails | The default models come from Hugging Face on first use. Allow outbound HTTPS or prepare the cache and set `HF_HUB_OFFLINE=1` |
| TLS errors behind a company proxy | `cx` trusts the operating system certificate store; install your CA there |
| `/console` returns 404 | Check that `console.enabled` is not `false` and run `make console`. The log says when the build is missing |
| Cannot sign in to the console | There is no token field. Run `cx link` for a single-use link, or set up `identity.sso`. See [Console](administrator/console.md) |
| Startup stops on `admin`, `orgs`, `default_org`, `identity.provider` or `identity.issuer` | Those settings were removed. Delete them from `values.yaml` |
| Installing modules is refused | `console.allow_install` is `false` in your configuration; remove it or set it to `true`. Modules baked into the image cannot be uninstalled from the console |
| agentgateway or Kong stack fails to start | Run `.venv/bin/cx token <agent> --jwt` first so that `.contextgw/jwks.json` exists |
| `cx eval` fails to import `ranx` | Install the `quality` extra |

## Errors from dependencies

| Error | Cause and fix |
|---|---|
| `rate_limited` (429) | Wait for `Retry-After`, or adjust `limits`. `GET /cx/v1/usage` shows the quota |
| `unavailable`: `this feature needs llm.upstream` | Set `llm.upstream` |
| `unavailable`: `LLM call failed` | Check the upstream URL, `llm.api_key` and `llm.model` |
| `unavailable`: a classifier or remote guardrail did not answer | Restore the service, or set `fail_open: true` if you accept unchecked content |
| `outbound calls to ... are not allowed` | The egress guard refused the address. Review `EGRESS_BLOCK_PRIVATE` and `EGRESS_ALLOW` |
| `chat passthrough is not configured` (404) | Set `llm.upstream` |
| Requests fail while limits are on and Valkey is unreachable | Restore Valkey, or unset `limits.rate_store` to count in process. The result cache treats an outage as a miss |
| Health shows `events: connecting` | NATS is unreachable. Search keeps working and events resume when it returns |
| `/cx/v1/health/ready` answers 503 | PostgreSQL is unreachable; the body says which. Check `DB_DSN` |
| A document is found by keyword but never by meaning | Its vector is missing. Run `cx store check --repair` |

## Kubernetes

```bash
kubectl -n contextgw rollout status deploy/contextgw --timeout=15m
kubectl -n contextgw get pods
kubectl -n contextgw logs deploy/contextgw
```

A pod that is running but not ready cannot reach PostgreSQL: see `curl localhost:8080/cx/v1/health/ready` from inside it. A pending pod usually means the `data` PVC is not bound: set its `storageClassName` to a ReadWriteMany class. The namespace's network policy allows ingress on port 8080 only. The container exits when Valkey, NATS, OPA or the gateway exits, and Kubernetes restarts it. The first start downloads models, so it needs outbound HTTPS and can take several minutes. See [Kubernetes](installation/kubernetes.md).

## Still stuck?

Open an [issue](https://github.com/context2/contextgw/issues) with the version from `/cx/v1/health`, the `request_id` and the relevant log lines. Remove tokens and secrets first.
