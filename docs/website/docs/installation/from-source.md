---
title: Install from source
---

## Requirements

- Python 3.11 or newer
- `git`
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

## Index and serve

```bash
.venv/bin/cx reindex    # sync the spaces into the store, then exit
.venv/bin/cx serve      # REST, MCP and A2A on port 8080
```

```bash
curl -s localhost:8080/cx/v1/health
```

The result contains `"status":"ok"` and `"version":"0.0.2"`.

`cx` with no command also starts the server.

## Choose the address and config file

```bash
.venv/bin/cx serve --host 127.0.0.1 --port 9000
HOST=127.0.0.1 PORT=9000 .venv/bin/cx serve
.venv/bin/cx -c path/to/cx.yaml serve
GATEWAY_CONFIG=path/to/cx.yaml .venv/bin/cx serve
```

The default host is `0.0.0.0`. Without `-c` or `GATEWAY_CONFIG`, `cx` reads `./cx.yaml`. Relative paths in a config file resolve against its folder. Values written as `env:NAME` come from environment variables.

With no config file at all, the server still starts with local sign-in, no spaces, admins in group `admins` and the console endpoints on.

All keys are listed in [Configuration](../reference/configuration.md).

## Build the web console

```bash
make console
```

This runs `pnpm install --frozen-lockfile` and `pnpm build` in `console/`, writing `console/dist`. The repository's `cx.yaml` already has:

```yaml
console:
  enabled: true
  path: console/dist
```

Restart the server, then print a sign-in token:

```bash
.venv/bin/cx token console-admin --group admins
make token ADMIN=me TTL=28800
```

Both print an admin token. Open `http://localhost:8080/console` and paste it.

:::caution
`console.allow_install` is `false`. Set it to `true` only if console admins should be able to run `pip install` for optional modules on this host.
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
