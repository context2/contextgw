---
mdx:
  format: mdx
title: Guardrails
---

import { GuardrailFan } from '@site/src/components/Fan';

Context Gateway applies fixed code rules first and model checks second, on top of access control. Retrieved content is always treated as untrusted data.

:::warning
Detectors only flag or redact what they recognise. Published adaptive attacks evade every one of them. Never treat a flag, or its absence, as a security boundary.
:::

## Where guardrails apply

<GuardrailFan />

Content checks run after retrieval, and replies are checked again on the chat passthrough.

```mermaid
flowchart LR
    I[Identity] --> A[Authorization] --> L[Request limits] --> R[Retrieval] --> C[Content chain] --> M[Agent or LLM]
    M -.->|chat passthrough reply| O[Reply checks]
    S[Sources] -.->|optional quarantine| R
```

Content guardrails run on the strings returned to a caller (content, metadata, table rows and recalled memories), in the order listed. Redaction happens on the way out: the store keeps the source text. Content flagged as prompt injection is marked, not changed, so the agent decides.

## What runs

| Guardrail | Setting | Default |
|---|---|---|
| Secrets redaction | `pipeline.guardrails` | On; no space can turn it off |
| Injection pattern scan, with look-alike character normalisation | `pipeline.guardrails` | On |
| Hidden text, hidden markup, exfiltration links | `invisible-text`, `markup-sanitizer`, `exfiltration-links` | On in the repository's `cx.yaml` |
| PII | `pii-redaction`, `network-pii`, `presidio-pii` | Off |
| Denylist | `denylist` | Off |
| Injection classifier (ONNX, `onnx` extra) | `injection-classifier` | Off |
| Harmful content | `{type: safety-classifier, url, model}` | Off |
| Your own or a managed service | `{type: remote, url, headers}` | Off |
| Chat reply checks | `llm.guard_output` | On |
| Grounding judge | `llm.grounding` | Off |
| Quarantine at ingest | `pipeline.ingest_on_flag: quarantine` | `index` |
| Memory write gate | `pipeline.memory_on_flag: reject` | `reject` in the repository's `cx.yaml`; `store` if unset |
| Source trust | `spaces.<id>.trust`: `internal`, `external`, `public` | `internal` |
| Spotlighting | `retrieval.spotlight`: `delimit`, `datamark` on augment | `none` |
| Rate limits and quotas | `limits.rate_per_minute`, `limits.user_rate_per_minute`, `limits.tokens_per_day` | Off |
| Outbound calls | `EGRESS_BLOCK_PRIVATE`, `EGRESS_ALLOW` | Metadata and link-local blocked |

If `pipeline.guardrails` is not set at all, the chain is `secrets-redaction` and `prompt-injection-scan` only.

:::caution
The global chain is whatever you configure. A `pipeline.guardrails` list, or a chain saved in the console, that omits `secrets-redaction` runs without it. Keep it in the list.
:::

## Built-in content rules

| Guardrail | Does | Flag | Options |
|---|---|---|---|
| `secrets-redaction` | Removes API keys and tokens from common cloud, source-hosting, chat, payment and package services, JWTs, bearer tokens, private keys, passwords in connection URLs and `password=` style assignments | `secret_redacted` | none |
| `prompt-injection-scan` | Flags instructions aimed at the model, jailbreak phrasings, orders to send data to a URL and fake tool-call markup; never changes the text | `possible_prompt_injection` | none |
| `pii-redaction` | Removes email addresses, phone and card numbers, IBANs and US social security numbers | `pii_redacted` | none |
| `network-pii` | Removes IPv4 and IPv6 addresses | `pii_redacted` | none |
| `presidio-pii` | Named-entity PII detection with Microsoft Presidio (`presidio` extra) | `pii_redacted` | `entities`, `language`, `mode` (`replace`, `mask`, `hash`), `score_threshold` |
| `invisible-text` | Removes zero-width, Unicode tag and bidi control characters | `hidden_text_removed` | none |
| `markup-sanitizer` | Removes HTML comments, scripts, styles and hidden elements; visible text stays | `markup_removed` | none |
| `exfiltration-links` | Removes external images, `javascript:` and `data:` URLs, and external links whose query carries a long opaque payload | `link_neutralized` | `allow_hosts` (hosts and their subdomains to keep) |
| `denylist` | Removes configured terms and patterns; does nothing without options; an invalid regex stops startup | `term_redacted` | `terms` (whole words, any case), `patterns` (regexes), `replacement` |

Each entry in the chain is a name, or a mapping with `type` and options:

```yaml
pipeline:
  guardrails:
    - secrets-redaction
    - prompt-injection-scan
    - invisible-text
    - markup-sanitizer
    - type: exfiltration-links
      allow_hosts: [docs.example.com, cdn.example.com]
    - type: denylist
      terms: [Project Falcon, acme-internal]
      patterns: ['\bORD-\d{6}\b']
      replacement: "[REMOVED]"
```

## Model-backed guardrails

| Guardrail | How it works | If it cannot answer |
|---|---|---|
| `injection-classifier` | A local ONNX classifier scored over overlapping windows; flags at `threshold` 0.9 by default | Runs locally |
| `safety-classifier` | A safety model behind an OpenAI-compatible endpoint; flags `unsafe_content` | Request fails with `unavailable`, or with `fail_open: true` continues with `safety_unchecked` |
| `remote` | `POST {"text"}` to your service, which answers `{"flags": [...], "text": ...}` (`text` optional) | Request fails with `unavailable`, or with `fail_open: true` continues with `guardrail_unchecked` |

## Flags

| Flag | Meaning |
|---|---|
| `possible_prompt_injection` | Content resembles an instruction to the model |
| `secret_redacted` | Credentials were removed |
| `pii_redacted` | Personal data was removed |
| `hidden_text_removed` | Invisible or bidi control characters were removed |
| `markup_removed` | Comments, scripts, styles or hidden elements were removed |
| `link_neutralized` | An external image, script URL or payload link was removed |
| `term_redacted` | A denylist term or pattern was removed |
| `truncated` | Content was cut to fit the token budget |
| `unsafe_content` | A safety classifier judged the text harmful |
| `safety_unchecked` | The safety classifier did not answer, and processing continued |
| `guardrail_unchecked` | A remote guardrail did not answer, and processing continued |
| `ungrounded_claim` | A model reply makes a claim the retrieved context does not support |
| `grounding_unchecked` | Grounding could not be judged |

Clients should accept flags they do not know.

## Per-space chains and source trust

```yaml
spaces:
  vendor-feed:
    read: ["*"]
    trust: external                 # internal | external | public
    guardrails: [pii-redaction]     # added after the global chain
    guardrails_off: [network-pii]   # skipped here; never secrets-redaction
```

A space that is not `internal` also gets the injection scan and the hidden text, markup and exfiltration link guardrails. Flagged content from it never enters an augmented prompt. The trust level is passed to OPA as `input.trust`. Set `trust` in `cx.yaml`.

## At ingest and on memory writes

- With `ingest_on_flag: quarantine`, chunks flagged as prompt injection are never indexed. The sync status lists the affected documents.
- With `memory_on_flag: reject`, a flagged memory is not stored, and `remember` reports the number as `rejected`.

## Chat replies

With `llm.guard_output` on, the passthrough guards the model's reply, including tool-call arguments. A streamed reply is held until the upstream finishes, which delays the first token. Flags are returned in the `X-CX-Flags` header and written to the audit log. The model's tokens count against the agent's daily quota. With `llm.grounding`, the upstream model also judges whether the reply is supported by the retrieved context.

## Spotlighting

`retrieval.spotlight` marks retrieved text in an augmented prompt with a marker that is random for each request, so a document cannot forge it. `delimit` wraps the block between markers. `datamark` joins its words with the marker character.

## Rate limits

Per-minute limits (per agent, and per user across agents) use a sliding window. The daily token quota counts tokens returned to each agent. A refused call gets `rate_limited` with `Retry-After`. Set `limits.rate_store` to a Valkey or Redis URL to share counts across replicas. See [Limits](../administrator/limits.md).

## Outbound calls

Connectors, key discovery, parsers, model-backed guardrails and LLM plug-ins do not call cloud metadata or link-local addresses. Set `EGRESS_BLOCK_PRIVATE=1` to refuse all non-public addresses, and list exceptions as CIDRs in `EGRESS_ALLOW`. The chat passthrough, OPA, Valkey and databases are operator settings and are not filtered. The guard resolves names before the call, so it does not stop DNS rebinding. Use an egress proxy where that matters.

## Building agents on cx

Retrieved text is untrusted. For guarantees that hold against adaptive attacks, control data flow in the agent:

- Plan the tool calls before reading retrieved content, and do not let that content change the plan.
- Read untrusted content with a model that has no tools, and pass on only structured values.
- Never combine private data, untrusted content and a way to send data out in one step without approval.

See CaMeL ([arXiv 2503.18813](https://arxiv.org/abs/2503.18813)) and "Design Patterns for Securing LLM Agents against Prompt Injections" ([arXiv 2506.08837](https://arxiv.org/abs/2506.08837)).

To configure guardrails, see the [administrator guide](../administrator/guardrails.md).
