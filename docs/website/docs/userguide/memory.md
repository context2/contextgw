---
title: Memory
---

Memory lets an agent keep what a user tells it across conversations: preferences, facts, ways of working.

A memory belongs to the exact agent and user pair in the token. Another user, another agent acting for the same user, or the agent acting alone sees nothing. Memories never appear in `search`, `list_spaces`, `graph` or `fetch_document`.

## Remember

Send chat messages (only the user's turns count) or one statement.

```bash
curl -s localhost:8080/cx/v1/memories -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"messages": "I deploy with canary releases"}'
```

The answer lists each operation: `op` (`add`, `update` or `delete`), `memory_id`, `content` and `flags`. `rejected` counts statements refused by the write gate.

## Recall

```bash
curl -s "localhost:8080/cx/v1/memories?query=deploy&top_k=5" -H "Authorization: Bearer $TOKEN"
curl -s localhost:8080/cx/v1/memories -H "Authorization: Bearer $TOKEN"   # newest first
```

Recall ranks by relevance, recency and importance. Results have the [search](search.md) shape, with the memory id as `chunk_id`. `top_k` defaults to 10; `token_budget` is accepted.

## Forget

```bash
curl -s -X DELETE "localhost:8080/cx/v1/memories?memory_id=m_0123456789ab" -H "Authorization: Bearer $TOKEN"
curl -s -X DELETE localhost:8080/cx/v1/memories -H "Authorization: Bearer $TOKEN"   # every one of yours
```

An id owned by someone else answers `not_found`.

MCP clients use the `remember`, `recall` and `forget` tools. [`augment`](augment.md) and the chat passthrough add relevant memories automatically; set `retrieval.memory: false` to skip, or `retrieval.remember: true` to remember the latest user message.

## Configure

```yaml
pipeline:
  memory: verbatim       # keep statements as said, replacing near-duplicates
  # memory: llm          # an LLM (llm.upstream) extracts facts and adds, updates or deletes memories
  memory_scope: agent    # or user: every agent acting for the same user shares their memories
  memory_ttl_days: 0     # forget memories untouched this many days; 0 keeps them
  memory_on_flag: reject # store | reject: memories flagged as prompt injection
```

- `verbatim` gives every memory importance 0.5. `llm` rates each from 0 to 1.
- With `memory_scope: user`, an agent acting alone still keeps its own.
- Expired memories are removed when that owner's memories are next read.
- `memory_on_flag` defaults to `store` if omitted; the shipped `cx.yaml` sets `reject`. The gate needs a guardrail that raises `possible_prompt_injection` in `pipeline.guardrails`.

Memories are one-chunk documents in a reserved space with a single owner grant, so every backend, search mode and guardrail applies to them. They are not [versioned](versions.md).

## Administration

Admins see memory counts per owner in `GET /cx/v1/admin/status`. The console's Agents page lists memories by agent and user and forgets them singly or all at once (`POST /cx/v1/admin/console/memories/forget` with `memory_id`, or `agent` and optionally `user`).

See the [agent memory tutorial](../tutorials/agent-memory.md).
