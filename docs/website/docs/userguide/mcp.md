---
title: MCP
---

Context Gateway serves the Model Context Protocol over Streamable HTTP at `/mcp`. The server is stateless and answers with JSON.

## Connect a client

Add the server to your MCP client's configuration:

```json
{
  "mcpServers": {
    "context-gateway": {
      "type": "http",
      "url": "http://localhost:8080/mcp",
      "headers": { "Authorization": "Bearer <your token>" }
    }
  }
}
```

The exact file format depends on the client. Get a token on the console's Connect page or as described in [Tokens](../administrator/tokens.md). A person signed in through single sign-on can also create a personal token under My tokens in Settings.

## Authorization

A request to `/mcp` without a valid bearer token gets HTTP `401` with a `WWW-Authenticate: Bearer resource_metadata=...` challenge. The metadata (RFC 9728) at `/.well-known/oauth-protected-resource/mcp` names the gateway as the authorization server, so an MCP client can register itself, send the person to a consent screen and receive tokens without a pasted header. An app that asks for no scope gets `cx:search` only. Behind a proxy, set `identity.resource` to the public URL. Every tool call authenticates again.

## Shared sessions

Several agents that work for one person on one task can share notes through a shared session. One agent opens a session and names the other agents of the same user that may join. Each posts what the others need (a finding, a decision, what remains) and reads what the others posted.

```text
coder      session_start  {"title": "fix the login bug", "agents": ["reviewer"]}   returns session_id
coder      session_post   {"session_id": "ss_...", "content": "the bug is in token refresh"}
reviewer   session_read   {"session_id": "ss_..."}                                 oldest first
reviewer   session_post   {"session_id": "ss_...", "content": "agreed; the test is missing"}
```

- **Who may use a session.** The same user, and only the agent that started it and the agents it names. Anyone else gets `not_found`, the same answer as for a session that does not exist. The token must act for a user, so a session never crosses people.
- **Notes are untrusted data.** They are guardrailed like search results. A note that looks like a prompt injection is refused when `memory_on_flag` is `reject`, and flagged when it is `store`.
- **Expiry.** A session lasts `ttl_hours` (24 by default, 168 at most). Then it is unreadable, and the retention sweep deletes it and its notes. Any agent that may use a session can end it with `session_end`.
- **Limits.** 20 sessions per user, 200 notes of up to 8000 characters per session.
- **Kept apart from knowledge.** Sessions are not spaces. Search, `ask` and `graph` never return them, and they are not memories.
- **Scopes.** `session_start`, `session_post` and `session_end` need `cx:write`. `session_read` and `session_list` need `cx:read`.

## Tools

| Tool | Arguments | Kind |
|---|---|---|
| `capabilities` | none | read |
| `list_spaces` | none | read |
| `search` | `query`, `spaces`, `top_k`, `token_budget`, `filters`, `mode` | read |
| `fetch_document` | `document_id`, `section`, `token_budget` | read |
| `get_related` | `chunk_id`, `top_k` | read |
| `graph` | `spaces` | read |
| `list_tables` | none | read |
| `query_table` | `sql`, `max_rows` | read |
| `ingest` | `space_id`, `document_id`, `content`, `title`, `content_type`, `acl`, `metadata` | write |
| `delete_document` | `document_id` | destructive |
| `remember` | `messages` | write |
| `recall` | `query`, `top_k` | read |
| `forget` | `memory_id` | destructive |
| `session_start` | `title`, `agents`, `ttl_hours` | write |
| `session_post` | `session_id`, `content` | write |
| `session_read` | `session_id`, `since`, `limit` | read |
| `session_list` | none | read |
| `session_end` | `session_id` | destructive |
| `test_source` | `source` | admin, read |
| `create_space` | `space_id`, `name`, `read`, `write`, `description`, `sources` | admin, write |
| `connect_source` | `space_id`, `source` | admin, write |
| `update_source` | `space_id`, `name`, `changes` | admin, write |
| `disconnect_source` | `space_id`, `name` | admin, destructive |
| `list_sources` | `space_id` | admin, read |
| `sync_space` | `space_id`, `force` | admin, write |

The last seven are listed when the console is on, and need a developer or admin, or a token with the `cx:spaces` or `cx:*`
permission, which changes only spaces it may write to. A `source` is what the console's
space form saves, such as `{"type": "github", "repo": "acme/docs", "token": "env:GITHUB_TOKEN"}`; secrets are only ever
`env:` references. Connecting a source that cannot start (a missing setting) fails at once, and a connected space
syncs in the background.

`augment`, `ask_table`, `health` and `usage` are not MCP tools. For `expand`, `diversity` and `max_per_document`, use [REST](rest.md).

## Resources and prompts

- Resource `cx://{space_id}/{document_id}` (Markdown): attach a document you may read. The id may contain `/`.
- Prompt `cited_answer`: arguments `question` and optional comma-separated `spaces`. It returns the top 5 passages as cited context with the question.

## Errors

Tool errors carry the same problem details JSON as REST, with `code` and `request_id`. Authentication fails at the HTTP layer.

Behind a gateway, see [AI gateways](ai-gateways.md). Start with [Connect an agent](../get-started/connect-an-agent.md).
