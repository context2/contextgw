---
title: REST API
---

The REST binding is served under `/cx/v1`. The running gateway describes it with OpenAPI 3.1 at
`/cx/v1/openapi.json`, with interactive documentation at `/cx/v1/docs`. The vendor-neutral contract is in the
[specification](./specification.md).

## Conventions

- **Authentication:** `Authorization: Bearer <token>` (an opaque `cx_...` token or a JWT) on every call, except `health`, the OpenAPI document and the
  signed webhook.
- **Content type:** JSON. Errors are `application/problem+json`; see [Flags and errors](./flags-and-errors.md).
- **Request id:** most responses carry `request_id` in the body (`health` and `usage` do not). `augment` and the chat
  passthrough send it in the `X-Request-Id` header.
- **Unknown fields:** ignored at the top level of requests. Unknown keys in `filters` and `retrieval` are rejected.
- **Tracing:** W3C `traceparent` is continued.

```bash
TOKEN=$(cx token dev-assistant --group engineering)
curl -s localhost:8080/cx/v1/search -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"query": "how do I roll back a deployment?"}'
```

## Operations

| Method | Path | Operation | MCP tool | Success |
|---|---|---|---|---|
| GET | `/cx/v1/capabilities` | `capabilities` | `capabilities` | 200 |
| GET | `/cx/v1/spaces` | `list_spaces` | `list_spaces` | 200 |
| POST | `/cx/v1/search` | `search` | `search` | 200 |
| GET | `/cx/v1/documents/{document_id}` | `fetch_document` | `fetch_document` | 200 |
| GET | `/cx/v1/chunks/{chunk_id}/related` | `get_related` | `get_related` | 200 |
| GET | `/cx/v1/graph` | `graph` | `graph` | 200 |
| POST | `/cx/v1/augment` | `augment` | | 200 |
| POST | `/cx/v1/documents` | `ingest` | `ingest` | 201 |
| DELETE | `/cx/v1/documents/{document_id}` | `delete_document` | `delete_document` | 200 |
| GET | `/cx/v1/tables` | `list_tables` | `list_tables` | 200 |
| POST | `/cx/v1/tables/query` | `query_table` | `query_table` | 200 |
| POST | `/cx/v1/tables/ask` | `ask_table` | | 200 |
| POST | `/cx/v1/memories` | `remember` | `remember` | 201 |
| GET | `/cx/v1/memories` | `recall` | `recall` | 200 |
| DELETE | `/cx/v1/memories` | `forget` | `forget` | 200 |
| POST | `/cx/v1/shared-sessions` | `session_start` | `session_start` | 201 |
| GET | `/cx/v1/shared-sessions` | `session_list` | `session_list` | 200 |
| GET | `/cx/v1/shared-sessions/{session_id}` | `session_read` | `session_read` | 200 |
| POST | `/cx/v1/shared-sessions/{session_id}/notes` | `session_post` | `session_post` | 201 |
| DELETE | `/cx/v1/shared-sessions/{session_id}` | `session_end` | `session_end` | 200 |
| GET | `/cx/v1/usage` | `usage` | | 200 |
| GET | `/cx/v1/health` | `health` | | 200 |
| GET | `/cx/v1/health/live` | | | 200 |
| GET | `/cx/v1/health/ready` | | | 200, or 503 while PostgreSQL or Qdrant is unreachable |

:::note
A `document_id` is a path without its extension. The `{document_id}` route parameter matches one path segment, so an
id that contains `/` cannot be fetched or deleted through these two routes. Use the MCP tools for such ids.
:::

## search

`POST /cx/v1/search`

| Field | Type | Default | Meaning |
|---|---|---|---|
| `query` | string, up to 8,000 characters | required | Question or keywords |
| `spaces` | list of ids | all readable | Spaces to search |
| `mode` | `keyword`, `vector`, `hybrid` | the strongest available | Must be listed in `capabilities.search.modes` |
| `top_k` | positive integer | `limits.default_top_k` | Capped at `limits.max_top_k` |
| `token_budget` | positive integer | none | Total content returned fits within it |
| `filters.source` | list of strings | none | Source names, such as `files` or `github` |
| `filters.updated_after` | date-time with zone | none | Only newer documents |
| `expand` | 0 to 5 | `0` | Neighbouring chunks around each hit |
| `max_per_document` | positive integer | none | Cap per document |
| `diversity` | 0 to 1 | `0` | Maximal marginal relevance |

```json
{
  "results": [
    {
      "chunk_id": "c_0f3a9d1b2c4e",
      "document_id": "service-deployment",
      "space_id": "engineering",
      "content": "Service deployment > Rollback\n\n...",
      "score": 1.0,
      "metadata": {"title": "Service deployment", "source": "files"},
      "highlights": [[22, 30]],
      "flags": []
    }
  ],
  "usage": {"tokens_returned": 120},
  "request_id": "req_5c1e2a7b9d04"
}
```

The values above are illustrative.

## Documents, related chunks and the graph

| Call | Parameters |
|---|---|
| `GET /cx/v1/documents/{document_id}` | `section` (a heading), `token_budget` |
| `GET /cx/v1/chunks/{chunk_id}/related` | `top_k` (default 5) |
| `GET /cx/v1/graph` | `space`, repeatable |

## augment

`POST /cx/v1/augment` takes any chat-completions request and returns it with one added system message of cited,
permission-filtered context. Other fields pass through. `messages` is limited to 2,000 entries and 2,000,000
characters.

| `retrieval` field | Default | Meaning |
|---|---|---|
| `spaces` | all readable | Spaces to search |
| `mode` | the strongest available | Search mode |
| `top_k` | `5` | Results |
| `token_budget` | `1500` | Token budget of the context |
| `expand` | `1` | Neighbouring chunks, 0 to 5 |
| `max_per_document` | `2` | Cap per document |
| `diversity` | `0` | 0 to 1 |
| `memory` | `true` | Add the caller's relevant memories |
| `remember` | `false` | Remember the latest user message |
| `spotlight` | `none` | `none`, `delimit` or `datamark`: mark retrieved text with a random marker |

## Writing documents

`POST /cx/v1/documents` needs write access to the space.

| Field | Default | Meaning |
|---|---|---|
| `space_id` | required | Target space |
| `document_id` | required | Sending the same id again replaces the document |
| `content` | required | The text |
| `title` | the document id | Title |
| `content_type` | `text/markdown` | `text/markdown`, `text/plain`, `text/csv` or `text/html` |
| `acl.read` | `["*"]` | Narrows access inside the space |
| `metadata` | `{}` | Extra metadata. The gateway sets `source` and `source_url` itself |

## Tables

| Call | Body |
|---|---|
| `GET /cx/v1/tables` | |
| `POST /cx/v1/tables/query` | `sql` (one read-only `SELECT`), `max_rows` (200, up to 1,000) |
| `POST /cx/v1/tables/ask` | `question`, `spaces`. Needs `llm.upstream` |

Queries are limited to tables from CSV documents the caller may read, and are aborted after 2 seconds.

## Shared sessions

| Call | Parameters |
|---|---|
| `POST /cx/v1/shared-sessions` | `title`, `agents` (other agents of the same user that may join, up to 20), `ttl_hours` (24, up to 168) |
| `GET /cx/v1/shared-sessions` | none: the sessions the caller may use, with their note counts |
| `GET /cx/v1/shared-sessions/{session_id}` | `since` (ISO time with zone), `limit` (50, up to 200), `token_budget` |
| `POST /cx/v1/shared-sessions/{session_id}/notes` | `content`, up to 8000 characters |
| `DELETE /cx/v1/shared-sessions/{session_id}` | none: deletes the session and its notes |

All five need a token that acts for a user. See [Shared sessions](../userguide/mcp.md#shared-sessions).

## Memory

| Call | Parameters |
|---|---|
| `POST /cx/v1/memories` | `messages`: chat messages (the user's turns count) or one statement |
| `GET /cx/v1/memories` | `query` (omit to list newest first), `top_k` (10), `token_budget` |
| `DELETE /cx/v1/memories` | `memory_id`; omit it to forget every memory of the caller |

:::warning
`DELETE /cx/v1/memories` without `memory_id` permanently removes every memory of the calling agent and user.
:::

## Spaces and sources

With the console on, admins, developers and tokens with the `cx:spaces` or `cx:*` scope create spaces and connect sources.
Anyone but an admin changes only spaces they may write to, and whoever creates a space may write it.

| Method | Path | Body |
|---|---|---|
| POST | `/cx/v1/spaces` | `space_id`, `name`, `read`, and optionally `write`, `description`, `sources` |
| POST | `/cx/v1/spaces/{space_id}/sources` | `source`; replaces a source of the same name |
| DELETE | `/cx/v1/spaces/{space_id}/sources/{name}` | The source's type, or a JSON source's name |
| POST | `/cx/v1/sources/test` | `source`; lists its first documents without saving it |
| PATCH | `/cx/v1/spaces/{space_id}/sources/{name}` | `changes`: only the settings to change; a source values.yaml added is changed there |
| GET | `/cx/v1/spaces/{space_id}/sources` | Each source's name, type, where it reads from and who added it, never its credentials, whether the space is syncing, and the last sync |
| POST | `/cx/v1/spaces/{space_id}/sync` | `force=true` re-indexes unchanged documents; the sync runs in the background |

## Admin

These need the caller's role to hold the permission: `admin` for the audit log, and a developer for the spaces they may write (status, sync and versions). A token limited away from `cx:admin` is refused.

| Method | Path | Parameters |
|---|---|---|
| GET | `/cx/v1/admin/status` | Spaces, versions, last sync and memory counts |
| GET | `/cx/v1/admin/audit` | `agent`, `user`, `op`, `since`, `until` (ISO 8601 with zone), `limit` (100, up to 1,000). Newest first |
| POST | `/cx/v1/admin/sync` | `force=true` re-indexes unchanged documents |
| GET | `/cx/v1/admin/spaces/{space_id}/versions` | |
| POST | `/cx/v1/admin/spaces/{space_id}/snapshot` | `label` |
| POST | `/cx/v1/admin/spaces/{space_id}/rollback` | `to`, for example `v3` |
| POST | `/cx/v1/admin/spaces/{space_id}/resume` | |

## Webhooks

`POST /cx/v1/hooks/{space_id}` re-syncs a space and answers `202`. It needs `pipeline.webhook_secret`. The signature
replaces the token and must be one of:

- [Standard Webhooks](https://www.standardwebhooks.com/): `webhook-id`, `webhook-timestamp` (within 300 seconds) and
  `webhook-signature`. A `whsec_` secret is base64.
- GitHub: `X-Hub-Signature-256: sha256=<HMAC-SHA256 of the body>`.

## Console API

Served under `/cx/v1/admin/console` unless `console.enabled` is `false`. Each endpoint needs a role that holds its permission: `admin`, `developer` or `member`, most to least powerful (see the [web console](../administrator/console.md)). These
endpoints support the web console and are not part of CXI. The OpenAPI document of a running gateway lists their
request bodies.

| Method | Path | Purpose |
|---|---|---|
| GET | `/events` | Server-sent events; `changed` follows writes and syncs |
| GET | `/modules` | Plugins and marketplace modules |
| POST | `/modules/install`, `/modules/update`, `/modules/uninstall` | Manage a module (`extra`, and for install `version`); needs `console.allow_install` |
| POST | `/explain` | Why a caller can read a document or not (`document_id`, `subject`, `groups`, `act`) |
| GET, PUT | `/models` | Model and language model settings |
| POST | `/restart` | Restart the server |
| GET | `/connect` | Whether tokens can be issued here, issuer, audience and groups to suggest |
| GET | `/grants` | Grants to suggest when editing access |
| GET, POST | `/tokens` | List issued tokens, or issue one (`subject`, `groups`, `act`, `scopes`, `ttl_hours`: 168, up to 8760, 0 never expires; `rate_per_minute` limits the token) |
| POST | `/tokens/{token_id}/revoke` | Revoke a token |
| POST | `/tokens/{token_id}/renew` | Issue a replacement and revoke the old one |
| GET, PUT | `/guardrails` | Read or replace the guardrail chain |
| PUT | `/guardrails/settings` | Identity, authorization and request limits |
| POST | `/guardrails/templates` | Save a chain as a template |
| DELETE | `/guardrails/templates/{template_id}` | Delete a template |
| GET | `/connector-types` | Connector types and their settings |
| POST | `/spaces` | Create a space |
| GET, PUT, DELETE | `/spaces/{space_id}` | Read, change or delete a space |
| GET, PUT | `/spaces/{space_id}/people` | Who may read and write a space |
| GET | `/spaces-removed` | Spaces from `values.yaml` that were deleted |
| POST | `/spaces/{space_id}/reset` | Return a space to what `values.yaml` says |
| GET, POST, DELETE | `/spaces/{space_id}/files` | List, upload or delete (`path`) uploaded files |
| GET | `/spaces/{space_id}/files/download` | Download an uploaded file |
| POST | `/spaces/{space_id}/folders` | Create an upload folder |
| GET, DELETE | `/spaces/{space_id}/documents/{document_id}` | Read a document, or remove an uploaded or pushed one |
| GET | `/dependencies` | What the gateway depends on and its state |
| POST | `/sources/test` | Try a source without saving it |
| GET, PUT | `/runtime` | Runtime settings |
| POST | `/sync` | Sync one space or all (`space_id`, `force`) |
| GET | `/agents` | Agents seen, their usage and memories |
| POST | `/agents/access` | Change an agent's groups and permissions |
| PUT | `/agents/space`, `/agents/grant`, `/agents/limit` | Change an agent's spaces, grants and limits |
| GET | `/agents/{agent}/history` | An agent's recent activity |
| POST | `/memories/pin`, `/memories/forget` | Pin a memory, or forget by `memory_id`, or by `agent` and optionally `user` |
| GET | `/traces`, `/traces/{trace_id}` | Recent request traces |
| GET | `/oauth/apps` | Apps registered through OAuth |
| DELETE | `/oauth/apps/{app_id}` | Remove an app and end its tokens |
| GET | `/users` | People who signed in |
| POST | `/users/action` | Change a person's role or status |
| GET | `/playground` | What the Playground can run |
| POST | `/playground/search`, `/playground/ask` | Search or ask as an agent |
| POST | `/evaluate` | Run the golden set (`k`, `mode`) |
| POST | `/conformance` | Run the conformance kit against this gateway |

Tokens can be issued, revoked and renewed only when `identity.jwks` is a local file.

:::danger
Deleting a space removes every document in it. Deleting uploaded files removes them from disk.
:::

### Your own access

These serve every signed-in person, whatever their role, with the console's session cookie.

| Method | Path | Purpose |
|---|---|---|
| GET | `/cx/v1/me` | Who you are, your role, groups and the spaces you read |
| GET | `/cx/v1/me/playground` | What your Playground can use |
| POST | `/cx/v1/me/ask` | Ask a question as yourself |
| GET, POST | `/cx/v1/me/tokens` | List or issue your personal tokens |
| DELETE | `/cx/v1/me/tokens/{token_id}` | Revoke a personal token |
| GET, DELETE | `/cx/v1/me/sessions` | List your sessions, or end the others |
| DELETE | `/cx/v1/me/sessions/{session_id}` | End one session |
| GET | `/cx/v1/me/apps` | Apps you allowed |
| DELETE | `/cx/v1/me/apps/{app_id}` | Remove an app, ending its tokens |

## Outside /cx/v1

| Method | Path | Authentication | Purpose |
|---|---|---|---|
| POST | `/mcp` | bearer | MCP over Streamable HTTP |
| POST | `/a2a` | bearer | A2A JSON-RPC `message/send` |
| POST | `/v1/chat/completions` | bearer | Chat passthrough; needs `llm.upstream` |
| GET | `/.well-known/context-provider` | public | Discovery |
| GET | `/.well-known/agent-card.json` | public | A2A agent card |
| GET | `/.well-known/jwks.json` | public | The gateway's public signing keys |
| GET | `/.well-known/oauth-protected-resource` | public | RFC 9728 metadata, also at `/.well-known/oauth-protected-resource/mcp` |
| GET | `/.well-known/oauth-authorization-server` | public | RFC 8414 metadata, with the console on |
| POST | `/oauth/register` | public | Dynamic client registration (RFC 7591) |
| POST | `/oauth/device_authorization` | public | Device authorization (RFC 8628), used by `cx login` |
| POST | `/oauth/token` | client id | Authorization code with PKCE, refresh token and device code grants |
| POST | `/oauth/revoke` | client id | Revoke a token |
| GET | `/console/` | public files | The web console; its API calls need a signed-in person or a token |
| GET | `/console/login`, `/console/callback` | public | Single sign-on, when `identity.sso` is set |

The OAuth server is for MCP clients and apps; it is served while the console is enabled. People sign in through single sign-on and allow each app on a consent screen. Access tokens last one hour and refresh tokens 30 days. Without a `scope` an app gets `cx:search` only.

See [MCP](../userguide/mcp.md), [A2A](../userguide/a2a.md) and [AI gateways](../userguide/ai-gateways.md).
