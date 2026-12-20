---
title: FAQ
---

## General

### What is Context Gateway?

A service that answers AI agents' knowledge requests with cited, permission-filtered, guardrailed passages sized to a token budget, and keeps per-user memory. See the [introduction](introduction.md).

### What is CXI?

The [Context Interface Specification](reference/specification.md): a vendor-neutral contract for serving context, in the spirit of CNI. `cx` is one implementation of it. Anyone may implement it.

### Is it production ready?

It is before 1.0, so APIs and configuration may change. Test it against your own requirements, and read the [Kubernetes notes](installation/kubernetes.md) before deploying.

### What license is it under?

The code is proprietary: CXT2 keeps all rights, and the [license](https://github.com/context2/contextgw/blob/main/LICENSE) allows no copying, modifying, hosting or running without a written agreement. Versions up to 0.9.1 were released under Apache License 2.0, and copies of those stay under it. The specification text and its schemas are Apache License 2.0, so anyone may implement CXI.

### Is it an LLM gateway?

No. It runs behind one, or on its own. Its chat passthrough adds context and forwards to a single configured upstream.

## Setup

### Do I need an LLM or an external service?

It needs PostgreSQL with pgvector, which can run on your own host or a managed service. With the `onnx` extra it uses small local models. An LLM upstream is needed only for the chat passthrough, `ask_table` and the `llm` plug-ins.

### Which gateways work with it?

Any that can proxy MCP or HTTP and forward the caller's token. The repository includes stacks for agentgateway, Kong and WSO2 AI Gateway. See [AI gateways](userguide/ai-gateways.md).

### Which stores are supported?

PostgreSQL with the pgvector extension: it holds content, grants, versions, keyword search and the vectors. See [Storage](administrator/storage.md).

### Can I run more than one replica?

Yes. Valkey and NATS run inside each container, so point `VALKEY_URL` and `NATS_URL` at external instances to share the result cache, limit counters and events. Also set `identity.token_registry: postgres` so every replica knows the tokens issued.

### Which sources can it index?

Local folders, console uploads, SharePoint and OneDrive, Google Drive, S3 and compatible storage, GitHub (files, issues, pull requests and discussions), GitLab, Confluence, Jira Cloud, Notion, public Slack channels, Zendesk, websites listed in a sitemap, any JSON API, and about 35 more: wikis, forums, tickets, chat, mail, meetings, CRMs and file storage. All are built in. See [Connectors](userguide/connectors.md). You can also push documents with `ingest` or NATS, or write a [connector plug-in](developers/plugins.md).

### Can it run without internet access?

Yes, if the models and Python packages are available locally. Download the models in advance and set `HF_HUB_OFFLINE=1`, or run keyword search only.

## Security

### If a gateway already authenticates callers, why does `cx` check tokens again?

Access decisions must not depend on the component in front. `cx` validates every token itself and never trusts identity headers. It accepts only tokens it issued.

### How does delegation work?

A token with `act.sub` (or `on_behalf_of`) gets the intersection of what the agent and the user may read. See [Identity and access](core-concepts/identity-and-access.md).

### Who is an administrator?

A person whose single sign-on provider gives them the role `admin`, or a token made with `--role admin`. Other roles are `developer` and `member`; roles come only from the provider.

### Do guardrails stop prompt injection?

No. They flag and sanitise what they recognise, and adaptive attacks evade detectors. Treat retrieved text as untrusted and control data flow in your agent. See [Guardrails](core-concepts/guardrails.md#building-agents-on-cx).

### Are secrets removed from the index?

Secrets redaction runs on text as it is returned. The store holds the source text, so protect the store and the audit log like the sources themselves.

### Does the audit log contain content or queries?

No. It records who did what, which spaces and documents were involved, policy decisions, flags and error codes.

## Retrieval and memory

### Why do I only get keyword search?

No embedder is loaded. Install the `onnx` extra and set `pipeline.embedder: auto`.

### Are scores comparable between requests?

No. They are relative to the best hit within one response.

### Can one user see another user's memories?

No. A memory belongs to the agent and user pair in the token. With `memory_scope: user`, only agents acting for that same user share it.

### How do I undo a bad content update?

Run `cx rollback <space> --to <version>`, fix the source, then `cx resume <space>`. See [Versions](userguide/versions.md).

## Extending

### How do I add a plug-in?

Write a class that follows the interface and name it as `package.module:Class` in `values.yaml`. See [Plug-ins](developers/plugins.md).

### How do I check another provider against CXI?

```bash
pip install "contextgw[conformance]"
cx conformance https://provider.example --token "$TOKEN" --restricted-token "$NARROWER_TOKEN"
```

See [Conformance](developers/conformance.md).

### How do I contribute?

See [Contributing](developers/contributing.md).
