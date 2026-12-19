---
title: Command line
sidebar_label: CLI
---

The `cx` command runs the server and the operating tasks. From a virtualenv in a checkout it is `.venv/bin/cx`.

```text
cx [-c FILE] [COMMAND] [ARGS] [OPTIONS]
```

## Global options

| Option | Environment | Meaning |
|---|---|---|
| `-c`, `--config FILE` | `GATEWAY_VALUES` | Configuration file, or the YAML text itself. Without it, `./values.yaml` if present, else the [built-in defaults](./configuration.md#without-a-configuration-file) |
| `--help` | | Show help |

Put `-c` before the command: `cx -c path/to/values.yaml serve`. Running `cx` with no command serves.

Every command except `conformance` loads the configuration first. If `identity.jwks` names a local file that does not
exist, a development key set is created in its folder. All commands trust the operating system's certificate store for
outbound TLS.

## Commands

| Command | What it does |
|---|---|
| [`serve`](#serve) | Run the REST and MCP server (the default) |
| [`reindex`](#reindex) | Sync knowledge into the store and exit |
| [`eval`](#eval) | Score retrieval on the golden set |
| [`train`](#train) | Fine-tune the embedding model on your knowledge |
| [`versions`](#versions-snapshot-rollback-resume) | List a space's versions |
| [`snapshot`](#versions-snapshot-rollback-resume) | Keep a space's current content as a labelled version |
| [`rollback`](#versions-snapshot-rollback-resume) | Serve an earlier version again |
| [`resume`](#versions-snapshot-rollback-resume) | Let syncs update a rolled-back space again |
| [`check`](#check) | Validate the configuration and exit |
| [`token`](#token) | Mint a development token |
| [`console-link`](#console-link) | Print a single-use link that signs an admin in to the console |
| [`keys`](#keys) | List, rotate and retire the signing keys |
| [`login`](#login-logout-whoami), `logout`, `whoami` | Sign in to a gateway from the command line |
| [`audit-verify`](#audit-verify) | Check the audit log's hash chain |
| [`retention run`](#retention-run) | Remove audit lines and memories past their age |
| [`store check`](#store-check) | Compare Qdrant with PostgreSQL, and repair them |
| [`module`](#module) | List, install, update and uninstall marketplace modules |
| [`conformance`](#conformance) | Check a context provider over HTTP |

## check

```bash
cx check
```

Loads the configuration and prints `configuration ok`, or the error with exit status 1. Deploys run it before replacing a running gateway.

## serve

```bash
cx serve [--host HOST] [--port PORT]
```

| Option | Default | Meaning |
|---|---|---|
| `--host` | `HOST`, else `0.0.0.0` | Address to listen on |
| `--port` | `PORT`, else `8080` | Port to listen on |

The server syncs every space at startup, then every `pipeline.sync_interval` seconds.

:::warning
The default host `0.0.0.0` listens on every network interface. Use `--host 127.0.0.1` to keep a development gateway
local.
:::

## reindex

```bash
cx reindex
```

Runs one incremental sync of every space and prints the number of chunks indexed. Changed files are re-chunked,
deleted files are removed and access list changes apply.

## eval

```bash
cx eval [--golden FILE] [--k N] [--min-recall X] [--min-mrr X]
cx eval --compare contextualizer=none,lead     # or embedder, reranker, analyzer
```

| Option | Default | Meaning |
|---|---|---|
| `--golden` | `pipeline.golden` | Golden question set, a YAML file |
| `--k` | `5` | Results considered per question |
| `--min-recall` | `0.0` | Fail below this recall@k |
| `--min-mrr` | `0.0` | Fail below this mean reciprocal rank |

Needs the `quality` extra. It indexes into a throwaway PostgreSQL schema and Qdrant collection, dropped afterwards, so the live store is not touched, and runs each
case as its own principal. It prints a JSON report with recall@k, MRR, hit@1, misses and leaks. It exits with status 1
on any leak or a score below a threshold, so it works as a CI gate.

```yaml
cases:
  - query: how do I roll back a bad release
    as: {agent: dev-assistant, groups: [engineering]}
    expect: [service-deployment]          # documents that should be found
  - query: how do I get database access as a new hire
    as: {agent: random-bot}
    expect: [onboarding]
    forbid: [service-deployment]          # documents that must never be returned
```

## train

```bash
cx train [--base MODEL] [--out DIR] [--epochs N] [--batch-size N] [--golden FILE] [--k N]
```

| Option | Default | Meaning |
|---|---|---|
| `--base` | `sentence-transformers/all-MiniLM-L6-v2` | Model to start from |
| `--out` | `models/contextgw-embedder` | Folder for the fine-tuned model |
| `--epochs` | `1` | Training epochs |
| `--batch-size` | `16` | Batch size |
| `--golden` | `pipeline.golden` | Golden set used for the comparison |
| `--k` | `5` | Results considered per question |

Needs the `train` extra, and `quality` for the comparison. It syncs the store, fine-tunes on your own sections
(heading as query, body as passage), then compares keyword-only, base and tuned models on the golden set. Nothing is
trained on the golden set.

:::note
`train` first syncs the configured store without an embedding model. The next `cx reindex`, or the next server sync,
embeds the documents again.
:::

```bash
pip install -e ".[train,quality]"
cx train --out models/contextgw-embedder --epochs 3
# set pipeline.embedder: ./models/contextgw-embedder, then gate the change:
cx eval --min-recall 0.9 --min-mrr 0.8
```

## versions, snapshot, rollback, resume

```bash
cx versions SPACE
cx snapshot SPACE [--label TEXT]
cx rollback SPACE --to VERSION
cx resume SPACE
```

| Option | Default | Meaning |
|---|---|---|
| `--label` | `snapshot` | Label of the snapshot. Labelled versions are never pruned |
| `--to` | required | Version to serve, for example `v3` |

Each command prints the space's version registry as JSON. A rollback pins the space: syncs skip it until `resume`.
An unknown space or a failed action exits with an error message. These commands know the spaces in the configuration
file, not those created in the console.

```bash
cx snapshot engineering --label before-v2
cx rollback engineering --to v3
cx resume engineering
```

## token

```bash
cx token SUB [--group NAME]... [--act USER] [--scope SCOPE]... [--ttl SECONDS] [--rate N] [--role admin] [--jwt]
```

| Argument or option | Default | Meaning |
|---|---|---|
| `SUB` | required | Who the token is for, for example `dev-assistant` |
| `--group` | none | A group the token belongs to; repeat for more |
| `--act` | none | The end user the agent acts for |
| `--scope` | none | `cx:search`, `cx:read`, `cx:write`, `cx:spaces`, `cx:admin` or `cx:*`; repeat for more |
| `--ttl` | `3600` | Lifetime in seconds |
| `--rate` | none | This token's requests per minute |
| `--role` | none | `admin`: may use the admin API and the console |
| `--jwt` | off | Print a signed JWT instead of a short opaque `cx_...` token |

Works only when `identity.jwks` is a local file. With an identity provider, issue tokens there.

```bash
cx token me --role admin                      # sign in to the console
cx token dev-assistant --group engineering      # an agent in a group
cx token dev-assistant --act alice              # an agent acting for a user
```

## console-link

```bash
cx console-link [--name NAME] [--ttl SECONDS]
```

Prints a single-use URL that signs one admin in to the console, for the first install or when single sign-on is down. `--name` (default `admin`) is who it signs in, as shown in the audit log. `--ttl` (default `300`) is how many seconds the link can be used.

## keys

```bash
cx keys list
cx keys rotate
cx keys retire KID [--force]
```

Manage the local signing key set (`identity.jwks`). `list` shows the keys, newest first, with their age and which one signs. `rotate` adds a key and signs with it from now on; earlier tokens verify until their key is retired. `retire` removes a key and refuses while live tokens were signed with it, unless `--force`. Rotations and retirements go in the audit log.

## login, logout, whoami

```bash
cx login [--server URL]
cx logout [--server URL]
cx whoami [--server URL]
```

`login` signs in with a device code: it shows a code to approve in the browser and keeps the tokens in `~/.config/contextgw/credentials.json` (under `$XDG_CONFIG_HOME` when set). `logout` forgets the sign-in and revokes it at the gateway. `whoami` prints who the gateway says you are, your groups and spaces. `--server` defaults to `CX_SERVER`, else `identity.resource`, else `http://localhost:8080`.

## audit-verify

```bash
cx audit-verify
```

Checks the audit log's hash chain. Prints the number of lines verified, or the line where the chain breaks, and exits with status 1 when a line was changed, removed or reordered.

## retention run

```bash
cx retention run [--dry-run]
```

Removes audit lines older than `audit_retention_days`, memories past `memory_ttl_days` and expired shared sessions, then prints the counts as JSON, for example `{"audit": 12, "memories": 3, "sessions": 0}`. With `--dry-run` it removes nothing and prints what a sweep would remove. It exits with status 1 when the audit log cannot be read, and leaves the log as it was. See [Retention](../administrator/storage.md#retention).

## store check

```bash
cx store check [--repair]
```

Compares the vectors in Qdrant with the rows in PostgreSQL and prints the counts as JSON: `stray` points with no
row, `missing` rows with no vector, and `stale` points whose spaces or grants differ. It exits with status 1 when any
is found. `--repair` deletes stray points, embeds missing rows again and rewrites stale ones, and rebuilds a lost
collection. Writes wait while it runs. See [Store consistency](../administrator/observability.md#store-consistency).

## module

```bash
cx module list [--json]
cx module install NAME [--version X.Y.Z]
cx module update NAME
cx module uninstall NAME
```

| Option | Default |
|---|---|
| `--version` | The newest version whose `requires_contextgw` fits this gateway |

`list` shows each module's installed version, the newest that fits, and where the configuration uses it. `install`, `update` and `uninstall` print the result as JSON and exit with status 1 and the reason when refused: no marketplace, a bad signature or sha256, a lock for other platforms, a shared dependency at another version that breaks it (checked with `pip check` and undone), or, for `uninstall`, a module still in use. See [Optional modules](../installation/optional-modules.md).

## conformance

```bash
cx conformance URL --token TOKEN [--restricted-token TOKEN]
```

| Argument or option | Environment | Meaning |
|---|---|---|
| `URL` | | The provider's origin |
| `--token` | `GATEWAY_TOKEN` | Token to test with (required) |
| `--restricted-token` | `GATEWAY_RESTRICTED_TOKEN` | A narrower token, which enables the isolation checks |

Needs the `conformance` extra. It reads no local configuration. It exits with status 1 if any check fails. See
[Conformance](../developers/conformance.md).
