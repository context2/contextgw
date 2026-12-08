---
mdx:
  format: mdx
title: Introduction
slug: /
---

import Cards from '@site/src/components/Cards';

Context Gateway (`cx`) is an open-source context gateway for AI agents, from CXT2. Agents ask it for knowledge. It answers with passages that are cited, filtered to what the caller may read, guardrailed, and sized to a token budget. It also remembers what users tell their agents.

It answers over MCP, REST and A2A, behind any AI gateway or none. It implements the [Context Interface Specification](reference/specification.md) (CXI), a vendor-neutral contract for serving context, in the spirit of the Container Network Interface (CNI).

```mermaid
flowchart LR
    A[Agents and apps] --> G[AI gateway<br/>optional]
    G -->|MCP, REST, A2A| CX[Context Gateway]
    CX --> S[(Store<br/>SQLite, Postgres, Qdrant)]
    SRC[Folders, GitHub,<br/>Confluence, JSON APIs] -->|sync| CX
    CX -.->|optional| LLM[LLM upstream]
```

## Why use it

<Cards items={[
  { icon: 'grants', title: 'Isolation before ranking', text: 'Access is enforced inside every store query, so hidden documents never shape results or scores.' },
  { icon: 'pii-redaction', title: 'Delegation as intersection', text: 'An agent acting for a user sees only what both may read.' },
  { icon: 'cross-encoder', title: 'Hybrid retrieval', text: 'Keyword and vector search with small int8 models, reranking, freshness and a knowledge graph.' },
  { icon: 'secrets-redaction', title: 'Guardrails', text: 'Secret and PII redaction, prompt-injection flags, per-space chains and a bundled Open Policy Agent policy.' },
  { icon: 'verbatim-memory', title: 'Memory, versions and audit', text: 'Per-agent memory, rollback to any kept space version, and an audit record for reads and denials.' },
  { icon: 'links', title: 'Pluggable', text: 'Stores, connectors, parsers, models and policies are chosen in cx.yaml.' },
]} />

## Try it

You need Python 3.11 or newer. Run this from a checkout of the [repository](https://github.com/context2/contextgw):

```bash
python3 -m venv .venv && .venv/bin/pip install -e ".[onnx,documents,tiktoken]"
.venv/bin/cx serve                                   # REST and MCP on :8080
.venv/bin/cx token console-admin --group admins      # admin token
```

The web console at `http://localhost:8080/console` also needs a build (`make console`, which needs Node.js and pnpm). The [quickstart](get-started/quickstart.md) walks through the whole path.

## Project status

Context Gateway is at an early version (0.0.x). APIs and configuration may change before 1.0. The code and the specification are licensed under Apache License 2.0.

## Where to go next

<Cards items={[
  { icon: 'links', title: 'Architecture', text: 'Components, request flow and plug points.', to: '/docs/core-concepts/architecture' },
  { icon: 'files', title: 'Concepts', text: 'The vocabulary used across these pages.', to: '/docs/core-concepts/concepts' },
  { icon: 'safety-classifier', title: 'Features and use cases', text: 'What it does, and when to reach for it.', to: '/docs/key-features/features' },
]} />
