---
title: A2A
---

Other agents can delegate questions to Context Gateway over Agent2Agent (A2A). The gateway answers with cited passages the caller may read.

| Endpoint | Auth | Purpose |
|---|---|---|
| `GET /.well-known/agent-card.json` | public | Agent card (A2A protocol 0.3.0, JSON-RPC, no streaming, one `search` skill) |
| `POST /a2a` | bearer token | JSON-RPC 2.0 `message/send` |

## Send a message

```bash
curl -s localhost:8080/a2a -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' -d '{
  "jsonrpc": "2.0", "id": 1, "method": "message/send",
  "params": {
    "message": {"role": "user", "messageId": "1", "parts": [{"kind": "text", "text": "How do we roll back?"}]},
    "metadata": {"spaces": ["engineering"], "top_k": 5}
  }
}'
```

The text parts form the query. `params.metadata` takes optional `spaces` and `top_k` (default 5). The reply is an agent message with two parts:

- `text`: numbered, cited passages, or `No accessible knowledge matched.`
- `data`: the full [search](search.md) result.

## Create spaces and connect sources

A message with a data part that has an `action` runs it instead of a search: `create_space`, `connect_source`,
`update_source`, `disconnect_source`, `test_source`, `list_sources` or `sync_space`, with the same arguments as the [MCP tools](mcp.md#tools). It needs a developer or admin, or
a token with the `cx:spaces` or `cx:*` permission, and the console turned on.

```json
{"kind": "data", "data": {"action": "connect_source", "space_id": "docs",
  "source": {"type": "github", "repo": "acme/docs", "token": "env:GITHUB_TOKEN"}}}
```

## Errors

| JSON-RPC code | Meaning |
|---|---|
| `-32700` | Parse error |
| `-32600` | Invalid request (batches included) |
| `-32601` | Method not found; only `message/send` is supported |
| `-32602` | Invalid parameters |
| `-32000` | Any other gateway error; `data` holds the problem details |

A notification (no `id`) gets HTTP `204` and no reply. A missing or invalid token gets HTTP `401`.

The card's `url` is taken from the request's base URL, so make sure your proxy passes the public host.
