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
  memory_capture: explicit      # auto: augment also keeps worthwhile user turns, without a remember call
  memory_min_importance: 0      # adds and updates rated below this (0 to 1) are not stored
  memory_half_life_days: 0      # unused memories fade by this half-life and are pruned; 0 turns decay off
```

- `verbatim` gives every memory importance 0.5. `llm` rates each from 0 to 1.
- With `memory_scope: user`, an agent acting alone still keeps its own.
- Expired memories are removed when that owner's memories are next read.
- `memory_on_flag` defaults to `reject`; set `store` to keep flagged memories. The gate needs a guardrail that raises `possible_prompt_injection` in `pipeline.guardrails`.

### Automatic capture

With `memory_capture: auto`, [`augment`](augment.md) and the chat passthrough keep the user's latest turn without a `remember` call, once it passes a worth-keeping check. The check skips greetings, questions, one-off commands (`write`, `show`, `explain` and the like), text under three words, anything that looks like a secret, and anything that does not say something about the user (`I`, `my`, `we`). `retrieval.remember: true` still remembers a turn unconditionally. The planner (`verbatim` or `llm`) then decides whether the turn adds, updates or replaces a memory, and `memory_min_importance` drops the minor ones.

### Decay

With `memory_half_life_days` set, a memory's rank is its importance, halved for every half-life since it was last written or recalled, and lifted by up to 100% for repeated recalls. Each recall stores `accessed` and `hits` on the memory. A memory whose strength falls below 0.05 is pruned when its owner's memories are next read. Memories with importance 0.9 or more never fade. `memory_ttl_days` still applies as a hard limit.

### Caching

Recalls go through the [result cache](../administrator/limits.md) (`cache_ttl`), keyed by the caller's owner grant. Any memory add, update or forget clears the cache, so a forgotten memory is never served from it.

Memories are one-chunk documents in a reserved space with a single owner grant, so every search mode and guardrail applies to them. They are not [versioned](versions.md).

## Administration

Admins see memory counts per owner in `GET /cx/v1/admin/status`. The console's Agents page lists memories by agent and user and forgets them singly or all at once (`POST /cx/v1/admin/console/memories/forget` with `memory_id`, or `agent` and optionally `user`).

See the [agent memory tutorial](../tutorials/agent-memory.md).
