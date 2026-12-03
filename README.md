<p align="center">
  <img src="docs/logo.svg" width="72" height="72" alt="CXT2 logo">
</p>

<h1 align="center">Context Gateway</h1>

<p align="center">
  Permission-aware context for AI agents: cited, filtered to what the caller may read, guardrailed and sized to a budget.
</p>

<p align="center">
  <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/version-0.0.7-blue" alt="Version"></a>
  <a href="pyproject.toml"><img src="https://img.shields.io/badge/python-3.11%2B-3776ab" alt="Python"></a>
  <a href="docs/reference.md#every-way-in"><img src="https://img.shields.io/badge/MCP-streamable%20HTTP-black" alt="MCP"></a>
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
.venv/bin/cx token console-admin --group cx-admins             # sign in at http://localhost:8080/console
```

Or run the full stack, with OPA, OpenTelemetry and Jaeger:

```bash
docker compose -f deploy/compose.yaml up --build
```

## Documentation

- [Getting started](docs/getting-started.md)
- [Features and use cases](docs/FEATURES.md)
- [Reference](docs/reference.md): operations, access model, memory, plug points and configuration
- [Context Interface Specification](CXI.md)
- [Development](docs/development.md)

## Contributing

Issues and pull requests are welcome. Run `make test lint` before you open one; see [Development](docs/development.md).

## License

Apache License 2.0. See [LICENSE](LICENSE).
