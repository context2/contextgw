---
title: Contributing
---

Context Gateway is developed at [github.com/context2/contextgw](https://github.com/context2/contextgw) under a proprietary license.
Issues and pull requests are welcome.

## Ways to contribute

| Contribution | Where to start |
|---|---|
| Report a bug or ask for a feature | [Open an issue](https://github.com/context2/contextgw/issues) |
| Fix or extend the gateway | [Development](./development.md) |
| Add a connector, parser, guardrail or model | [Writing plugins](./plugins.md) |
| Implement or check the specification | [Conformance](./conformance.md) |
| Improve the documentation | The pages under `docs/website/docs` |

## Open a pull request

1. Fork the repository and create a branch from `main`.
2. Make your change, with tests for new behaviour.
3. Run the checks:

   ```bash
   make install     # create .venv with the development extras
   make hooks       # git hooks that run the checks on commit and push
   make check test  # ruff, comments, versions, modules, then pytest
   ```

4. Describe user-visible changes under `Unreleased` in `CHANGELOG.md`. If you changed a module's code or requirements, bump its version in `modules/marketplace.toml`.
5. Open the pull request. CI runs the full matrix, described in [Development](./development.md#continuous-integration).

## Conventions

- Python 3.11 or newer. Ruff checks the code, with a line length of 120.
- The core under `src/` has a line budget (3,500 lines until 1.0) that CI enforces. Anything optional, swappable or backed by a third-party
  service belongs in `modules/`.
- Source files start with the copyright and `SPDX-License-Identifier: LicenseRef-CXT2-Proprietary` header.
- Commit subjects follow Conventional Commits, for example `feat(console): ...` or `docs(spec): ...`. A hook and CI check them.
- Comments and docstrings are one line. `scripts/check_comments.py` fails on a wrapped one.
- Secrets never go into configuration files, tests or logs. Use `env:NAME` references.

## Change the specification

The [Context Interface Specification](../reference/specification.md) (CXI) evolves separately from Context Gateway, which is one
implementation of it. To propose a change:

1. Change `CXI.md`.
2. Change `spec/cxi.openapi.yaml` when message shapes change.
3. Add an entry to the changes section of `CXI.md`.
4. For a change to a **MUST**, add a conformance check, or explain why none is possible.

Before 1.0, a breaking change needs a minor version and a migration note.

## License

By sending a contribution you give CXT2 the right to use, change and license it under the terms of the project's [license](https://github.com/context2/contextgw/blob/main/LICENSE), and you confirm that you may do so. Changes to the specification in `spec/` and `CXI.md` stay under the Apache License 2.0.
