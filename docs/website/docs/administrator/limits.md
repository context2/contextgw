---
title: Limits
---

## Configure

```yaml
limits:
  max_top_k: 50
  default_top_k: 10
  rate_per_minute: 0         # per agent, sliding window; 0 disables
  user_rate_per_minute: 0    # per user across agents; 0 disables
  rate_store: env:VALKEY_URL   # shared counters; unset: this process
  tokens_per_day: 0          # per agent, counting returned tokens; 0 disables
  token_rate_per_minute: 0   # per token issued here; a token's own limit wins; 0 disables
  cache_ttl: 0               # seconds to cache search results per caller; 0 disables
  mcp_tool_timeout: 25       # seconds an MCP tool may run before the caller gets a timeout error; 0 disables
  cache_store: env:VALKEY_URL  # shared cache; unset: this process
```

## Rate limits and token quotas

- Over a limit, calls get `rate_limited` (HTTP 429) with `Retry-After` in seconds.
- The daily quota counts tokens returned to the agent. On the chat passthrough it also counts the model's reply usage.
- Admin and console operations are never limited, so a low agent limit cannot lock admins out.
- Counters live in the process unless `rate_store` is set. Use Valkey or Redis (`valkey://` or `redis://`) to share them across replicas. The image runs Valkey on `127.0.0.1` and sets `VALKEY_URL` to it; point `VALKEY_URL` at an external instance to share counters between replicas.
- With a limit enabled, keep the store reachable: limit checks need it.

## Check usage

```bash
curl -s localhost:8080/cx/v1/usage -H "Authorization: Bearer $TOKEN"
```

```json
{"agent": "dev-assistant", "requests_today": 42, "rate_per_minute": 60, "tokens_per_day": 100000,
 "tokens_remaining": 87500, "resets_at": 1796428800}
```

`requests_today` is `null` if the counter store is unreachable, and `rate_per_minute` is `null` when the agent has no
request limit. An agent's own limits, set on its page in the console or under `limits.agent_tokens_per_day` and
`limits.agent_rate_per_minute`, replace the gateway's for that agent; `0` is no limit. Without a quota, `tokens_per_day` is `null` and the last two fields are absent. This call is never refused for a used-up quota. The console's Agents page shows usage per agent.

## MCP tool deadline

`mcp_tool_timeout` bounds every MCP tool call. A call that runs longer returns an error that says to retry with a smaller `top_k` or `token_budget`, so a slow upstream never leaves the agent hanging.

## Result cache

`cache_ttl` caches search results. Entries are keyed by the request and the caller's grants, so callers never share one. Any sync or ingest change clears the cache.

With `cache_store` set (`values.yaml` uses `env:VALKEY_URL`), results are cached in Valkey and shared by replicas. Changes invalidate every entry through a generation counter. A Valkey outage counts as a cache miss, never an error. Without `cache_store`, the cache is in the process, up to 1024 entries.

## Fixed bounds

| Bound | Value |
|---|---|
| Query length | 8,000 characters |
| Chat request | 2,000 messages, 2,000,000 characters |
| `expand` | 0 to 5 |
| Table rows | `max_rows` up to 1000 |
| Table query time | 2 seconds |
| Audit query `limit` | up to 1000 |
| Console upload | 20 files per request, 10 MB each |

## Change at runtime

In the console, the Request Limits layer of the Guardrails page edits `rate_per_minute`, `tokens_per_day` and `rate_store`; the Runtime page edits result limits and `cache_ttl`; an agent's page sets its own limits. `user_rate_per_minute` and `token_rate_per_minute` are set in `values.yaml` only. Saved settings replace the starting ones at startup. See [Console](console.md).

A gateway in front can add coarse rate limits; the bundled [Kong](../userguide/ai-gateways.md) configuration allows 120 requests a minute.
