<img src="docs/website/static/img/logo.svg" width="96" height="96" align="left" alt="CXT2 logo">

<h1>Context Gateway</h1>

Permission-aware context for AI agents. Every result is cited, filtered to what the caller may read,
guardrailed and sized to a token budget.

<br clear="left">

<p align="center">
  <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/version-0.0.7-blue" alt="Version"></a>
  <a href="pyproject.toml"><img src="https://img.shields.io/badge/python-3.11%2B-3776ab" alt="Python"></a>
  <a href="docs/website/docs/userguide/rest.md"><img src="https://img.shields.io/badge/MCP-streamable%20HTTP-black" alt="MCP"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache%202.0-green" alt="License"></a>
</p>

---

Context Gateway (`cx`) answers agents' knowledge requests over MCP, REST and A2A, behind any AI gateway or none. It
implements the [Context Interface Specification](CXI.md) (CXI), a vendor-neutral contract for serving context, in the
spirit of CNI.

## Features

- **Isolation before ranking:** access is enforced inside every store query, so hidden documents never shape results.
- **Delegation as intersection:** an agent acting for a user sees only what both may read.
- **Hybrid retrieval:** keyword and vector search with small int8 models, reranking, freshness and a knowledge graph.
- **Guardrails:** secrets and PII redaction, prompt-injection flags, per-space chains, and a bundled OPA policy.
- **Memory, versions and audit:** per-agent memory, rollback to any space version, and every read audited.
- **Pluggable:** stores, connectors, parsers, models and policies are chosen in `cx.yaml`.

## Quick start

```bash
python3 -m venv .venv && .venv/bin/pip install -e ".[onnx,documents,tiktoken]"
.venv/bin/cx serve                                             # REST, MCP and the console on :8080
.venv/bin/cx token console-admin --group admins             # sign in at http://localhost:8080/console
```

Or run the full stack, with OPA, OpenTelemetry and Jaeger:

```bash
docker compose -f deploy/compose.yaml up --build
```

## Documentation

- [Documentation site](https://cxt2.xyz), built from [docs/website](docs/website/README.md)
- [Quickstart](docs/website/docs/get-started/quickstart.md)
- [Features](docs/website/docs/key-features/features.md)
- [Configuration reference](docs/website/docs/reference/configuration.md)
- [Context Interface Specification](CXI.md)
- [Development](docs/website/docs/developers/development.md)

## Contributing

Issues and pull requests are welcome. Run `make test lint` before you open one; see [Development](docs/website/docs/developers/development.md).

## License

Apache License 2.0. See [LICENSE](LICENSE).
