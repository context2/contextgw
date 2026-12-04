---
title: Augment LLM requests
---

`augment` takes a chat-completions request and returns it with one added system message of cited, permission-filtered context. Use it from a gateway request callout, or let the chat passthrough do the whole round trip.

## Augment

```bash
curl -s localhost:8080/cx/v1/augment -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{
    "model": "gpt-4o-mini",
    "messages": [{"role": "user", "content": "How do we roll back?"}],
    "retrieval": {"spaces": ["engineering"], "top_k": 5, "token_budget": 1500}
  }'
```

The response body is your request without `retrieval`. All other fields pass through unchanged. The request id is in the `X-Request-Id` header.

### The added context

- Inserted as a system message after your leading system messages.
- Fenced as reference data, not instructions.
- Cited as `[n]` with title and source URL.
- Results that look like prompt injection are marked. From spaces whose `trust` is not `internal`, they are left out.
- The caller's relevant [memories](memory.md) (up to 5) go in their own block.

Short or referential follow-ups borrow the previous user turn (`pipeline.rewriter`). A request with no user message is returned unchanged.

### Retrieval options

| Option | Default | Notes |
|---|---|---|
| `spaces`, `mode` | all readable, default mode | As in [search](search.md) |
| `top_k` | 5 | |
| `token_budget` | 1500 | |
| `expand` | 1 | 0 to 5 |
| `max_per_document` | 2 | |
| `diversity` | 0 | 0 to 1 |
| `memory` | `true` | Add relevant memories |
| `remember` | `false` | Remember the latest user message |
| `spotlight` | `none` | `delimit` or `datamark`: mark retrieved text with a per-request random marker a document cannot forge |

Unknown `retrieval` keys are rejected. A request holds up to 2,000 messages and 2,000,000 characters.

## Chat passthrough

Set an upstream, and `POST /v1/chat/completions` augments the request and forwards it, streaming included.

```yaml
llm:
  upstream: https://api.openai.com/v1
  api_key: env:OPENAI_API_KEY   # sent upstream; the caller's token is not forwarded
  guard_output: true            # run guardrails on replies
  grounding: false              # ask the model whether each reply is supported by the context
```

Any OpenAI-compatible client works:

```bash
export OPENAI_BASE_URL=http://localhost:8080/v1
export OPENAI_API_KEY=$TOKEN
```

Without `llm.upstream` the route answers `not_found`. The `model` in your request is forwarded as is. You can send a `retrieval` object here too.

### Reply checks

With `llm.guard_output` on, a streamed reply is held until the upstream finishes, then sent in the same events. This delays the first token. Guardrails cover reply text and tool call arguments. Flags are returned in the `X-CX-Flags` header and written to the audit log. The model's token usage counts against the caller's [daily quota](../administrator/limits.md).

With `llm.grounding`, a reply the model judges unsupported gets `ungrounded_claim` (`grounding_unchecked` if it could not be judged).

With `llm.guard_output: false`, the reply is relayed as it arrives, unchecked.

## Through a gateway

Point the gateway's LLM route at `/v1/chat/completions`, or call `/cx/v1/augment` from a request callout. Forward the caller's token. See [AI gateways](ai-gateways.md) and [Guard LLM traffic](../tutorials/guard-llm-traffic.md).
