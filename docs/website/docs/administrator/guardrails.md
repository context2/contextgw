---
title: Guardrails
---

Context Gateway applies fixed code rules first and model checks second.

:::warning
Detectors only flag. Published adaptive attacks evade every one of them, so never treat a flag, or its absence, as a security boundary.
:::

## What runs

| Guardrail | Setting | Default |
|---|---|---|
| Secrets redaction | `pipeline.guardrails` | on |
| Injection pattern scan, with look-alike character normalisation | `pipeline.guardrails` | on |
| Hidden text, hidden markup, exfiltration links | `invisible-text`, `markup-sanitizer`, `exfiltration-links` | on |
| PII | `pii-redaction`, `network-pii`, `presidio-pii` | off |
| Injection classifier (ONNX) | `injection-classifier` | off |
| Harmful content | `safety-classifier` | off |
| Your own or a managed service | `remote` | off |
| Chat reply checks | `llm.guard_output` | on |
| Grounding judge | `llm.grounding` | off |
| Quarantine at ingest | `pipeline.ingest_on_flag: quarantine` | `index` |
| Memory write gate | `pipeline.memory_on_flag: reject` | `reject` |
| Source trust | `spaces.<id>.trust` | `internal` |
| Spotlighting | `retrieval.spotlight` on augment | `none` |
| Rate limits | [Limits](limits.md) | off |
| Outbound calls | `EGRESS_BLOCK_PRIVATE`, `EGRESS_ALLOW` | metadata and link-local blocked |

If `pipeline.guardrails` is omitted, the chain is `secrets-redaction`, `prompt-injection-scan`, `invisible-text`, `markup-sanitizer` and `exfiltration-links`.

## Content guardrails

They run on every string returned to an agent (content, metadata, table cells, memories), in the order listed. Each entry is a name, or a mapping with `type` and options.

| Guardrail | Does | Flag | Options |
|---|---|---|---|
| `secrets-redaction` | Removes API keys and tokens (AWS, Google, GitHub, GitLab, Slack and its webhooks, Stripe, npm, PyPI, Hugging Face, SendGrid, Twilio, JWTs and others), Azure `AccountKey=`, bearer tokens, passwords, passwords in connection URLs and private keys | `secret_redacted` | none |
| `prompt-injection-scan` | Flags instructions to the model, jailbreak phrasings, orders to send data to a URL and fake tool call markup; never changes text | `possible_prompt_injection` | none |
| `pii-redaction` | Removes emails, phone and card numbers, IBANs and US social security numbers | `pii_redacted` | none |
| `network-pii` | Removes IPv4 and IPv6 addresses | `pii_redacted` | none |
| `invisible-text` | Removes zero-width characters, Unicode tag characters and bidi controls | `hidden_text_removed` | none |
| `markup-sanitizer` | Removes HTML comments, `script` and `style` elements and hidden elements; visible text stays | `markup_removed` | none |
| `exfiltration-links` | Replaces external images with alt text and `[image removed]`; drops `javascript:` and `data:` URLs and links whose query carries a long opaque payload | `link_neutralized` | `allow_hosts`: hosts and subdomains to keep |
| `denylist` | Removes configured terms and patterns; does nothing without options. An invalid regex stops startup | `term_redacted` | `terms` (whole words, any case), `patterns` (regexes), `replacement` (`[REDACTED]`) |
| `presidio-pii` | Named-entity PII with Microsoft Presidio (`presidio` extra) | `pii_redacted` | `entities`, `language` (`en`), `mode` (`replace`, `mask`, `hash`), `score_threshold` |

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

:::caution
Keep `secrets-redaction` in the chain. A space cannot turn it off, but a chain you write yourself, in `values.yaml` or the console, runs only what it lists.
:::

## Model guardrails

```yaml
pipeline:
  guardrails:
    - secrets-redaction
    - {type: injection-classifier, threshold: 0.9}
    - {type: safety-classifier, url: "http://vllm:8000/v1", model: your-safety-model}
    - {type: remote, url: "https://guard.example.com/check", headers: {Authorization: env:GUARD_AUTH}}
```

| Type | Options | Flags |
|---|---|---|
| `injection-classifier` (`onnx` extra) | `model` (a pinned DeBERTa prompt-injection model), `file`, `revision`, `threshold` (0.9), `threads` | `possible_prompt_injection` |
| `safety-classifier` (OpenAI-compatible endpoint) | `url`, `model`, `api_key`, `policy` (system prompt), `timeout` (10), `fail_open` (false) | `unsafe_content`, `safety_unchecked` |
| `remote` | `url`, `headers`, `timeout` (10), `fail_open` (false) | the service's flags, `guardrail_unchecked` |

A `remote` service receives `POST {"text": ...}` and answers `{"flags": [...], "text": "optional replacement"}`. When a safety or remote check cannot answer and `fail_open` is false, the request fails with `unavailable`.

## Per space and source trust

```yaml
spaces:
  vendor-docs:
    read: ["*"]
    trust: external              # internal | external | public
    guardrails: [pii-redaction]  # added after the gateway's chain
    guardrails_off: [network-pii]
```

A space that is not `internal` also gets the injection scan, hidden text, markup and exfiltration link guardrails. Flagged content from it never enters an augmented prompt. The trust level is passed to [OPA](policy.md) as `input.trust`.

## Ingest and memory gates

- `pipeline.ingest_on_flag: quarantine` keeps chunks flagged as injection out of the index. Quarantined documents are listed in admin status.
- `pipeline.memory_on_flag: reject` refuses flagged [memories](../userguide/memory.md).

## Chat replies

With `llm.guard_output` on, a streamed reply is held until the upstream finishes, then sent in the same events. This delays the first token. Flags are returned in the `X-CX-Flags` header and audited. `llm.grounding` adds `ungrounded_claim` or `grounding_unchecked`. See [Augment](../userguide/augment.md#chat-passthrough).

## Spotlighting

`retrieval.spotlight: delimit` wraps retrieved text between random markers. `datamark` joins its words with a random character. A document cannot forge either.

## Outbound calls

Connectors, discovery, parsers and LLM plugins never call cloud metadata or link-local addresses. Set `EGRESS_BLOCK_PRIVATE=1` to refuse all non-public addresses, and list exceptions as CIDRs in `EGRESS_ALLOW`. The chat passthrough, OPA, Valkey and databases are operator settings and are not filtered. The guard resolves names before the call, so it does not stop DNS rebinding; use an egress proxy where that matters.

## Try and change in the console

The Guardrails page orders the chain, turns guardrails on or off (saved and applied at once; the saved chain replaces `pipeline.guardrails` at startup) and tries it on sample text.

| Endpoint | Purpose |
|---|---|
| `GET /cx/v1/admin/console/guardrails` | Active chain, available guardrails, layers and templates |
| `PUT /cx/v1/admin/console/guardrails` | Replace the chain (names only, so default options) |
| `POST /cx/v1/admin/console/guardrails/try` | Run `text` through the chain |

### Templates

Not sure what to turn on? The Content tab starts with ready-made chains, redaction first and flags after. Apply one,
then change it as you like. A template that needs a module says which, and links to the Marketplace. Each card says
what applying it adds and removes, and Try runs it on the test panel's sample text before anything is saved
(`POST /cx/v1/admin/console/guardrails/try` takes `guardrails`, a chain to try). Save the chain in use as a template
of your own, and delete it later (`POST` and `DELETE /cx/v1/admin/console/guardrails/templates`). A space's Guardrails
tab applies a template to that space alone.

| Template | For | Chain |
|---|---|---|
| Essentials | Getting started, a small internal team | secrets, personal data |
| Internal knowledge | Wikis, runbooks, staff documents (the default) | secrets, hidden text, markup, payload links, injection patterns |
| Privacy first | HR, support tickets, customer records | Internal knowledge plus personal data and IP addresses |
| Outside content | Web pages, email, public tickets | secrets, personal data, hidden text, markup, payload links, injection patterns and the injection model (Small Models module) |
| Regulated | Finance, health, legal | Presidio PII (its module) on top of every pattern, and both injection checks |

## Building agents on retrieved content

Retrieved text is untrusted. For guarantees that hold against adaptive attacks, control data flow in the agent:

- Plan tool calls before reading retrieved content, and do not let that content change the plan.
- Read untrusted content with a model that has no tools, and pass on only structured values.
- Never combine private data, untrusted content and a way to send data out in one step without approval.

See CaMeL (arXiv 2503.18813) and "Design Patterns for Securing LLM Agents against Prompt Injections" (arXiv 2506.08837). All flags are listed in [Flags and errors](../reference/flags-and-errors.md).
