# Guardrails

Context Gateway applies fixed code rules first and model checks second. Detectors only flag: published adaptive
attacks evade every one of them, so never treat a flag, or its absence, as a security boundary.

## What runs

| Guardrail | Setting | Default |
|---|---|---|
| Secrets redaction | `pipeline.guardrails` | on, cannot be turned off |
| Injection pattern scan, with look-alike character normalisation | `pipeline.guardrails` | on |
| Hidden text, hidden markup, exfiltration links | `invisible-text`, `markup-sanitizer`, `exfiltration-links` | on in `cx.yaml` |
| PII | `pii-redaction`, `network-pii`, `presidio-pii` (`mode: replace\|mask\|hash`, `score_threshold`) | off |
| Injection classifier (ONNX, `onnx` extra) | `injection-classifier` | off |
| Harmful content | `{type: safety-classifier, url, model}` | off |
| Your own or a managed service | `{type: remote, url, headers}` | off |
| Chat reply checks | `llm.guard_output` | on |
| Grounding judge | `llm.grounding` | off |
| Quarantine at ingest | `pipeline.ingest_on_flag: quarantine` | `index` |
| Memory write gate | `pipeline.memory_on_flag: reject` | `reject` in `cx.yaml` |
| Source trust | `spaces.<id>.trust: internal\|external\|public` | `internal` |
| Spotlighting | `retrieval.spotlight: delimit\|datamark` on augment | `none` |
| Rate limits | `limits.rate_per_minute`, `limits.user_rate_per_minute`, `limits.tokens_per_day` | off |
| Outbound calls | `CX_EGRESS_BLOCK_PRIVATE`, `CX_EGRESS_ALLOW` | metadata and link-local blocked |

## Chat replies

With `llm.guard_output` on, a streamed reply is held until the upstream finishes, then sent in the same events.
This delays the first token. Flags are returned in the `X-CX-Flags` header and written to the audit log.

## Source trust

A space that is not `internal` also gets the injection scan, hidden text, markup and exfiltration link guardrails.
Flagged content from it never enters an augmented prompt. The trust level is passed to OPA as `input.trust`.

## Outbound calls

Connectors, discovery, parsers and LLM plugins never call cloud metadata or link-local addresses. Set
`CX_EGRESS_BLOCK_PRIVATE=1` to refuse all non-public addresses, and list the exceptions as CIDRs in
`CX_EGRESS_ALLOW`. The chat passthrough, OPA, Valkey and databases are operator settings and are not filtered. The
guard resolves names before the call, so it does not stop DNS rebinding; use an egress proxy where that matters.

## Building agents on cx

Retrieved text is untrusted. For guarantees that hold against adaptive attacks, control data flow in the agent:

- Plan the tool calls before reading retrieved content, and do not let that content change the plan.
- Read untrusted content with a model that has no tools, and pass on only structured values.
- Never combine private data, untrusted content and a way to send data out in one step without approval.

See CaMeL (arXiv 2503.18813) and "Design Patterns for Securing LLM Agents against Prompt Injections"
(arXiv 2506.08837).
