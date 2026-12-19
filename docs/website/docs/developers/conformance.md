---
title: Conformance
---

The [Context Interface Specification](../reference/specification.md) (CXI) defines conformance levels. The
conformance kit checks any context provider over HTTP, Context Gateway included.

## Levels

| Level | Requirements |
|---|---|
| Core | `capabilities`, `list_spaces`, `search`, `fetch_document`; one binding; identity validation; isolation before ranking; citations; audit |
| Standard | Core, plus MCP and REST, `token_budget`, filters, hybrid search, guardrail flags |
| Extended | Standard, plus `get_related`, `ingest`, `delete_document`, delegated identity |
| Context | Extended, plus `graph`, `augment` and structured tables |
| Memory | Context, plus `remember`, `recall` and `forget` |

Context Gateway implements the operations of every level. Hybrid search needs an embedding model: without one,
`capabilities` reports `keyword` as the only mode.

## Run the kit

From a checkout of the repository:

```bash
.venv/bin/pip install -e ".[conformance]"
.venv/bin/cx conformance https://provider.example --token "$TOKEN" --restricted-token "$NARROWER_TOKEN"
```

Against a local gateway with the example spaces:

```bash
.venv/bin/cx serve                      # in another terminal
TOKEN=$(.venv/bin/cx token dev-assistant --group engineering --group security)
NARROW=$(.venv/bin/cx token random-bot)
.venv/bin/cx conformance http://localhost:8080 --token "$TOKEN" --restricted-token "$NARROW"
```

The tokens can also come from `GATEWAY_TOKEN` and `GATEWAY_RESTRICTED_TOKEN`. The command prints one `PASS` or `FAIL` line per
check, then the number of checks passed and the levels met. It exits with status 1 if any check fails.

## What it checks

| Check | Level | Runs when |
|---|---|---|
| Discovery and `capabilities` match the schema | core | always; the rest is skipped if this fails |
| OpenAPI 3.1 is served at `{rest_base}/openapi.json` | core | always |
| `health` is public and matches the schema | core | always |
| A missing token is a 401 problem with a Bearer challenge | core | always |
| An invalid token is a 401 with `error="invalid_token"` | core | always |
| `list_spaces` matches the schema | core | always |
| `search` matches the schema and stays in readable spaces | core | always |
| `fetch_document` matches the schema | core | always |
| An unknown space is `forbidden` | core | always |
| An unknown document is `not_found` | core | always |
| A malformed request is `invalid_request` | core | always |
| `token_budget` is never exceeded | standard | always |
| Protected resource metadata (RFC 9728) | standard | the endpoint is advertised |
| MCP answers a missing token with 401 and a challenge | standard | MCP is advertised |
| MCP tools are named after the operations | standard | MCP is advertised |
| `get_related` matches the schema | extended | the operation is listed |
| `graph` and `list_tables` match the schema | context | the operations are listed |
| `recall` matches the schema | memory | the operation is listed |
| A restricted principal sees a subset of spaces | core | `--restricted-token` is given |
| No content from spaces the restricted principal cannot read | core | `--restricted-token` is given |

Each level counts only if it and every level below it ran at least one check and passed.

:::caution
A pass is not a proof. The kit does not test writes (`ingest`, `delete_document`, `remember`, `forget`), `augment`,
`query_table`, isolation through ranking or prompt-injection flags. Isolation through ranking and injection flags need
seeded data, so test them in your own suite.
:::

## How Context Gateway tests itself

The test suite checks isolation, identity, token budgets, error codes and injection flags, and the storage contract
runs against PostgreSQL with pgvector. `tests/test_api/test_conformance.py` runs the kit against a live server over HTTP, and
checks that it catches a provider that leaks. See [Development](./development.md#continuous-integration).

The console's Quality page can also run the kit against its own gateway.

## Implement CXI yourself

Anyone may implement CXI, in any language. Start from the specification and
[`spec/cxi.openapi.yaml`](https://github.com/context2/contextgw/blob/main/spec/cxi.openapi.yaml), then run the kit against
your provider.
