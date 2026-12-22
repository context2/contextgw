# AGENTS.md

Guidance for AI coding agents working in this repository. Humans: see README.md and the docs site.

## What this is

Context Gateway (`contextgw`): permission-aware context for AI agents, served over MCP (`/mcp`), REST (`/cx/v1`), A2A
(`/a2a`) and a chat-completions passthrough. One `Context` object (`src/services/context.py`) sits behind every binding.

## Layout

- `src/api/mcp.py`: the MCP binding (tools, resources, prompt); `src/api/v1`: REST
- `src/gateway`: app wiring and the chat/A2A routes; `src/services`: search, ingest, memory; `src/core`: config, errors
- `modules/`: optional plugins (connectors, guardrails, providers, models, extensions), versioned and shipped apart
- `console/`: the React admin console (pnpm, Vite, Mantine); the documentation site is the separate `context2/website` repository
- `tests/`: pytest; `scripts/`: release, version, comment and catalog checks; `values.yaml`: the default settings

## Commands

```bash
make install        # virtualenv with dev extras
make test           # pytest, on an in-process store when PostgreSQL is down
make check          # ruff, comment rule, version agreement, module and catalog checks
make console-lint   # console type check, oxlint, stylelint
make serve          # REST + MCP on :8080
```

## Conventions

- Name: `cx` is only the command-line tool. Everything else (images, databases, k8s resources, paths, keys) is `contextgw`.
- Comments are one line each. Never wrap a comment onto a second line; shorten it. `scripts/check_comments.py` enforces it.
- Lines stay within 120 characters (ruff). New Python files start with the SPDX header the others carry.
- Commits follow Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`). Never add a `Co-Authored-By` trailer for an
  assistant, and never mention AI in commits, pull requests, tags or release notes.
- Errors are `ContextgwError` with a stable code; every binding serialises them the same way.
- A setting is a `Config` field in `src/core/config.py`, listed in `SECTIONS`, documented in `values.yaml` and in
  `docs/reference/configuration.md` in the `context2/website` repository.
- Tests: new behaviour gets a test beside the existing ones; `tests/conftest.py` builds the sample gateway.

## MCP tools

Tools must be easy for a model to choose. Write each description as when to use it, then what it returns, and name the
tool to call next. Read-only tools carry `READ_ONLY`; destructive ones say so. `tools/list` is filtered per caller in
`build_mcp`, so a caller is only offered tools they may use. Every tool runs under `limits.mcp_tool_timeout`.

## Releasing

1. Put the notes under `## [Unreleased]` in CHANGELOG.md.
2. Open a pull request from a `release/x.y.z` branch whose last commit is `chore: release x.y.z`. It changes
   `pyproject.toml`, `src/core/model.py` and CHANGELOG.md to the same version (`make check` verifies).
3. After it merges to `main`, tag the merge commit `vx.y.z` and push the tag; the release workflow builds the image.
