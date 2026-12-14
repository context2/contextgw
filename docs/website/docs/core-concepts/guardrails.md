---
mdx:
  format: mdx
title: Guardrails
---

import Diagram from '@site/src/components/Diagram';

import { GuardrailFan } from '@site/src/components/Fan';

Context Gateway applies fixed code rules first and model checks second, on top of access control. Retrieved content is always treated as untrusted data.

:::warning
Detectors only flag or redact what they recognise. Published adaptive attacks evade every one of them. Never treat a flag, or its absence, as a security boundary.
:::

## Where guardrails apply

<GuardrailFan />

Content checks run after retrieval, and replies are checked again on the chat passthrough.

<Diagram name="guardrails" />

Content guardrails run on the strings returned to a caller (content, metadata, table rows and recalled memories), in the order listed. Redaction happens on the way out: the store keeps the source text. Content flagged as prompt injection is marked, not changed, so the agent decides.

## What runs

| Guardrail | Setting | Default |
|---|---|---|
| Secrets redaction | `pipeline.guardrails` | On; no space can turn it off |
| Injection pattern scan, with look-alike character normalisation | `pipeline.guardrails` | On |
| Hidden text, hidden markup, exfiltration links | `invisible-text`, `markup-sanitizer`, `exfiltration-links` | On |
| PII | `pii-redaction`, `network-pii`, `presidio-pii` | Off |
| Denylist | `denylist` | Off |
| Injection classifier (ONNX, `onnx` extra) | `injection-classifier` | Off |
| Harmful content | `{type: safety-classifier, url, model}` | Off |
| Your own or a managed service | `{type: remote, url, headers}` | Off |
| Chat reply checks | `llm.guard_output` | On |
| Grounding judge | `llm.grounding` | Off |
| Quarantine at ingest | `pipeline.ingest_on_flag: quarantine` | `index` |
| Memory write gate | `pipeline.memory_on_flag: reject` | `reject` |
| Source trust | `spaces.<id>.trust`: `internal`, `external`, `public` | `internal` |
| Spotlighting | `retrieval.spotlight`: `delimit`, `datamark` on augment | `none` |
| Rate limits and quotas | `limits.rate_per_minute`, `limits.user_rate_per_minute`, `limits.tokens_per_day` | Off |
| Outbound calls | `EGRESS_BLOCK_PRIVATE`, `EGRESS_ALLOW` | Metadata and link-local blocked |

If `pipeline.guardrails` is not set at all, the chain is `secrets-redaction`, `prompt-injection-scan`, `invisible-text`, `markup-sanitizer` and `exfiltration-links`.

See the [administrator guide](../administrator/guardrails.md) for every guardrail's options, and the templates that start a chain. A chain you write yourself, in `values.yaml` or the console, runs only what it lists, so keep `secrets-redaction` in it.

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

## Source trust

A space's `trust` (`internal`, `external` or `public`) is set in `values.yaml`. A space that is not `internal` also gets the injection scan and the hidden text, markup and exfiltration link guardrails, and flagged content from it never enters an augmented prompt. The level is passed to OPA as `input.trust`. A space can add guardrails of its own, or turn off the gateway's (never `secrets-redaction`); see the [administrator guide](../administrator/guardrails.md#per-space-and-source-trust).

## At ingest and on memory writes

- With `ingest_on_flag: quarantine`, chunks flagged as prompt injection are never indexed. The sync status lists the affected documents.
- With `memory_on_flag: reject`, a flagged memory is not stored, and `remember` reports the number as `rejected`.

## Chat replies

With `llm.guard_output` on, the passthrough guards the model's reply, including tool-call arguments. A streamed reply is held until the upstream finishes, which delays the first token. Flags are returned in the `X-CX-Flags` header and written to the audit log. The model's tokens count against the agent's daily quota. With `llm.grounding`, the upstream model also judges whether the reply is supported by the retrieved context.

## Spotlighting

`retrieval.spotlight` marks retrieved text in an augmented prompt with a marker that is random for each request, so a document cannot forge it. `delimit` wraps the block between markers. `datamark` joins its words with the marker character.

## Rate limits

Per-minute limits (per agent, and per user across agents) use a sliding window. The daily token quota counts tokens returned to each agent. A refused call gets `rate_limited` with `Retry-After`. Set `limits.rate_store` to a Valkey or Redis URL to share counts across replicas. See [Limits](../administrator/limits.md).

## Building agents on retrieved content

Retrieved text is untrusted. For guarantees that hold against adaptive attacks, control data flow in the agent:

- Plan the tool calls before reading retrieved content, and do not let that content change the plan.
- Read untrusted content with a model that has no tools, and pass on only structured values.
- Never combine private data, untrusted content and a way to send data out in one step without approval.

See CaMeL ([arXiv 2503.18813](https://arxiv.org/abs/2503.18813)) and "Design Patterns for Securing LLM Agents against Prompt Injections" ([arXiv 2506.08837](https://arxiv.org/abs/2506.08837)).
