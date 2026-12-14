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
  memory_token_budget: 0        # tokens of memories augment adds, up to ten; 0 adds the five most relevant
```

- `verbatim` gives every memory importance 0.5. `llm` rates each from 0 to 1.
- With `memory_scope: user`, an agent acting alone still keeps its own.
- Expired memories are removed when that owner's memories are next read.
- `memory_on_flag` defaults to `reject`; set `store` to keep flagged memories. The gate needs a guardrail that raises `possible_prompt_injection` in `pipeline.guardrails`.

### Automatic capture

With `memory_capture: auto`, [`augment`](augment.md) and the chat passthrough keep the user's latest turn without a `remember` call, once it passes a worth-keeping check. The check skips greetings, questions, one-off commands (`write`, `show`, `explain` and the like), text under three words, anything that looks like a secret, and anything that does not say something about the user (`I`, `my`, `we`). `retrieval.remember: true` still remembers a turn unconditionally. The planner (`verbatim` or `llm`) then decides whether the turn adds, updates or replaces a memory, and `memory_min_importance` drops the minor ones.

Capture runs in the background after the answer is sent, so the planner never slows the chat down. A memory captured this way can be recalled a moment after the turn, not within it.

In `verbatim` mode a statement that restates a fact replaces the old one, not only a near-duplicate: where the user lives (`I live in…`, `I moved to…`), where they work, their name, and any `my <thing> is…`. `I live in Lisbon` followed by `I moved to Porto` leaves one memory.

### Decay

With `memory_half_life_days` set, a memory's rank is its importance, halved for every half-life since it was last written or recalled, and lifted by up to 100% for repeated recalls. Each recall stores `accessed` and `hits` on the memory. A memory whose strength falls below 0.05 is pruned when its owner's memories are next read. Memories with importance 0.9 or more never fade. `memory_ttl_days` still applies as a hard limit.

When the `llm` planner is in use, the faded memories of an owner are folded into one digest memory (`origin: digest`) before they are removed, so the gist stays. Without it, or if it fails, they are simply removed.

### Pinning and provenance

Every memory records its `origin` (`remember`, `auto` or `digest`) and, when the planner changed what was said, the user's turn it came from (`source_turn`). Pin a memory on the console's Agents page, or with `POST /cx/v1/admin/console/memories/pin` (`memory_id`, `pinned`): a pinned memory never fades and never expires. The page also shows each memory's importance, last recall and number of recalls.

### Recall budget

By default `augment` adds the five most relevant memories. With `memory_token_budget` set it considers up to ten and adds as many as fit in that many tokens.

### Caching

Recalls go through the [result cache](../administrator/limits.md) (`cache_ttl`), kept per owner. A memory add, update, forget or prune clears only that owner's cached recalls, so one busy agent does not flush everyone else's, and a forgotten memory is never served from the cache. Forgetting or pinning from the console clears the whole cache.

Memories are one-chunk documents in a reserved space with a single owner grant, so every search mode and guardrail applies to them. They are not [versioned](versions.md).

## Administration

Admins see memory counts per owner in `GET /cx/v1/admin/status`. The console's Agents page lists memories by agent and user (your own agents, or every agent for a developer or admin) and forgets them singly or all at once (`POST /cx/v1/admin/console/memories/forget` with `memory_id`, or `agent` and optionally `user`).

See the [agent memory tutorial](../tutorials/agent-memory.md).
