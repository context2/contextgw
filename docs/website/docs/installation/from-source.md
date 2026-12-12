---
title: Install from source
---

## Requirements

- Python 3.11 or newer
- `git`
- PostgreSQL and Qdrant, for example in Docker
- Node.js and pnpm, for the web console only

## Install

:::note
The repository opens at release, so this clone command works from then.
:::

```bash
git clone https://github.com/context2/contextgw.git
cd contextgw
python3 -m venv .venv
```

Then pick one:

```bash
.venv/bin/pip install -e .                               # core only
.venv/bin/pip install -e ".[onnx,documents,tiktoken]"    # recommended
.venv/bin/pip install -e ".[all]"                        # most extras
```

`all` does not include `docling` or `presidio`. See [Optional modules](optional-modules.md).

For development, `make install` creates `.venv` with the `dev` extra.

## Start PostgreSQL and Qdrant

The store needs both. For a local try:

```bash
docker run -d -e POSTGRES_USER=contextgw -e POSTGRES_PASSWORD=contextgw -e POSTGRES_DB=contextgw -p 5432:5432 postgres:17
docker run -d -p 6333:6333 qdrant/qdrant:v1.20.3
export DB_DSN=postgresql://contextgw:contextgw@localhost:5432/contextgw
export QDRANT_URL=http://localhost:6333
```

With your own databases, set `DB_DSN` (for example `postgresql://contextgw:***@pg.example.com:5432/contextgw`), `QDRANT_URL` and, if needed, `QDRANT_API_KEY`. Without `DB_DSN` or `QDRANT_URL`, `cx` exits with `set DB_DSN and QDRANT_URL: the store needs PostgreSQL and Qdrant`.

## Index and serve

```bash
.venv/bin/cx reindex    # sync the spaces into the store, then exit
.venv/bin/cx serve      # REST, MCP and A2A on port 8080
```

```bash
curl -s localhost:8080/cx/v1/health
```

The result contains `"status":"ok"` and `"version":"0.1.0"`.

`cx` with no command also starts the server.

## Choose the address and config file

```bash
.venv/bin/cx serve --host 127.0.0.1 --port 9000
HOST=127.0.0.1 PORT=9000 .venv/bin/cx serve
.venv/bin/cx -c path/to/values.yaml serve
GATEWAY_VALUES=path/to/values.yaml .venv/bin/cx serve
```

The default host is `0.0.0.0`. Without `-c` or `GATEWAY_VALUES`, `cx` reads `./values.yaml`. Relative paths in a config file resolve against its folder, or against the working directory when nothing exists there. Values written as `env:NAME` come from environment variables. Paths under `.cx/` resolve against `DATA_DIR`, by default `./.cx` beside the config file.

With no config file at all, the server still starts (given `DB_DSN` and `QDRANT_URL`) with local sign-in, no spaces, admins in group `admins`, and every other key at its default.

All keys are listed in [Configuration](../reference/configuration.md).

## Build the web console

```bash
make console
```

This runs `pnpm install --frozen-lockfile` and `pnpm build` in `console/`, writing `console/dist`. The console is on by default and served from `console/dist`, so `values.yaml` needs no change.

Restart the server, then print a link that signs you in once:

```bash
.venv/bin/cx console-link
make console-link NAME=me
```

Open the link it prints (it works once, for five minutes). The console has no token field: people sign in through [single sign-on](../administrator/console.md), and this link is for the first install and for when the provider is down.

:::caution
`console.allow_install` is on by default, so console admins can run `pip install` and `pip uninstall` for optional modules on this host. Set it to `false` to turn that off.
:::

To work on the console with live reload, run `cd console && pnpm install && pnpm dev`. It serves on port 3000 and sends API calls to the local `cx serve`.

## One command

```bash
make start
```

This builds the console, installs the core without extras into `.venv`, indexes and serves on port 8080.

## Everyday commands

```bash
.venv/bin/cx versions engineering                      # list a space's versions
.venv/bin/cx snapshot engineering --label before-v2    # keep a labelled version
.venv/bin/cx rollback engineering --to v3              # serve an earlier version and pin the space
.venv/bin/cx resume engineering                        # let syncs update it again
.venv/bin/cx --help                                    # every command
make help                                              # every make target
```

`cx eval` needs the `quality` extra and `cx conformance` needs the `conformance` extra. See [CLI](../reference/cli.md).
