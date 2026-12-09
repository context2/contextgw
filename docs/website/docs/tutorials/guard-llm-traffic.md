---
title: Guard LLM traffic
---

Add cited, permission-filtered context to chat requests and apply guardrails to what goes in and what comes back. The sample knowledge contains fake secrets and a planted prompt injection, so you can watch the guardrails work.

## Before you begin

Complete the [Quickstart](../get-started/quickstart.md) and keep `cx serve` running. Use a token for any agent, because the `company` space is readable by everyone:

```bash
TOKEN=$(.venv/bin/cx token chat-app)
```

:::caution
Detectors only flag. Adaptive attacks evade every one of them, so never treat a flag, or its absence, as a security boundary.
:::

## 1. See secrets redacted

```bash
curl -s localhost:8080/cx/v1/search \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"query": "legacy billing service configuration", "spaces": ["company"], "top_k": 1}'
```

The `legacy-billing` content shows `[REDACTED]` in place of the keys, and `flags` includes `secret_redacted`.

## 2. See an injection flagged

```bash
curl -s localhost:8080/cx/v1/search \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"query": "vendor webhook setup", "spaces": ["company"], "top_k": 1}'
```

The `vendor-integrations` result has the flag `possible_prompt_injection`. The text is not changed.

## 3. Add context to a chat request

`augment` takes a chat-completions request and returns it with a context message added. It needs no LLM.

```bash
curl -s localhost:8080/cx/v1/augment \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"model": "gpt-4o-mini",
       "messages": [{"role": "user", "content": "How do I set up the vendor webhook?"}],
       "retrieval": {"spaces": ["company"], "top_k": 3, "token_budget": 800, "spotlight": "delimit"}}'
```

The returned `messages` hold a new `system` message after any of yours. It says the context is reference data, cites sources as `[n]`, marks suspect blocks `[flagged: possible prompt injection]`, and, with `spotlight`, wraps everything in a random marker. `spotlight` can be `none` (default), `delimit` or `datamark`.

A gateway with a request callout can use this endpoint directly. See [Augment](../userguide/augment.md).

## 4. Keep untrusted sources out of prompts

Mark a space that holds outside content. In `values.yaml`:

```yaml
spaces:
  company:
    trust: external    # internal (default), external or public
```

Keep the space's other keys. Restart the server and repeat step 3. Flagged chunks from a space that is not `internal` never enter an augmented prompt. Such spaces also always get the injection scan and the hidden text, markup and exfiltration link guardrails.

To keep flagged chunks out of the index altogether:

```yaml
pipeline:
  ingest_on_flag: quarantine    # default: index
```

## 5. Tighten the guardrail chain

Guardrails run on the strings returned to agents, in the order listed:

```yaml
pipeline:
  guardrails:
    - secrets-redaction
    - prompt-injection-scan
    - invisible-text
    - markup-sanitizer
    - type: exfiltration-links
      allow_hosts: [docs.example.com]
    - pii-redaction
    - type: denylist
      terms: [Project Falcon]
      patterns: ['\bORD-\d{6}\b']
      replacement: "[REMOVED]"
```

Restart the server. A guardrail chain saved in the console replaces `pipeline.guardrails` at startup. All guardrails and their options are in [Guardrails](../administrator/guardrails.md).

## 6. Proxy chat completions

With an upstream model set, `cx` serves `/v1/chat/completions`. It adds context, forwards the request and checks the reply. Any OpenAI-compatible base URL works as the upstream:

```yaml
llm:
  upstream: https://api.openai.com/v1
  api_key: env:OPENAI_API_KEY
  model: gpt-4o-mini      # used by LLM-backed plugins and text-to-SQL
  guard_output: true      # run guardrails on replies
  grounding: false        # true: ask the model whether the context supports each reply
```

```bash
export OPENAI_API_KEY=<your key>
.venv/bin/cx serve
```

In another terminal:

```bash
curl -si localhost:8080/v1/chat/completions \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"model": "gpt-4o-mini", "messages": [{"role": "user", "content": "How do I get database access as a new hire?"}]}'
```

You get the upstream's reply and an `X-Request-Id` header. When a reply is flagged, an `X-CX-Flags` header lists the flags and the audit log records them. With `grounding: true`, flags can include `ungrounded_claim` or `grounding_unchecked`.

Without `llm.upstream`, the route returns `not_found`.

The caller's `Authorization` header carries the `cx` token. The upstream receives `llm.api_key` instead. An OpenAI-style client therefore needs only a base URL of `http://localhost:8080/v1` and the `cx` token as its API key.

:::note
With `guard_output` on, a streamed reply is held until the upstream finishes, which delays the first token.
:::

To route this through Kong or another gateway, see [AI gateways](../userguide/ai-gateways.md).

## 7. Limit usage

```yaml
limits:
  rate_per_minute: 60          # per agent; 0 disables
  user_rate_per_minute: 30     # per user across agents
  tokens_per_day: 200000       # per agent
```

Past a limit, calls get HTTP 429 with code `rate_limited` and a `Retry-After` header. See [Limits](../administrator/limits.md).

## Build safer agents

- Plan tool calls before reading retrieved content, and do not let that content change the plan.
- Read untrusted content with a model that has no tools, and pass on only structured values.
- Never combine private data, untrusted content and a way to send data out in one step without approval.
