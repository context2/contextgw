---
title: REST API
---

The REST binding lives at `/cx/v1`. Interactive docs are at `/cx/v1/docs`, and the OpenAPI 3.1 document at `/cx/v1/openapi.json`. See also the [REST reference](../reference/rest-api.md) and the [specification](../reference/specification.md).

## Operations

| Operation | MCP tool | REST |
|---|---|---|
| capabilities | `capabilities` | `GET /cx/v1/capabilities` |
| list_spaces | `list_spaces` | `GET /cx/v1/spaces` |
| search | `search` | `POST /cx/v1/search` |
| fetch_document | `fetch_document` | `GET /cx/v1/documents/{id}` |
| get_related | `get_related` | `GET /cx/v1/chunks/{id}/related` |
| graph | `graph` | `GET /cx/v1/graph` |
| ingest | `ingest` | `POST /cx/v1/documents` |
| delete_document | `delete_document` | `DELETE /cx/v1/documents/{id}` |
| augment | | `POST /cx/v1/augment` |
| list_tables | `list_tables` | `GET /cx/v1/tables` |
| query_table | `query_table` | `POST /cx/v1/tables/query` |
| ask_table | | `POST /cx/v1/tables/ask` |
| health | | `GET /cx/v1/health` |
| remember | `remember` | `POST /cx/v1/memories` |
| recall | `recall` | `GET /cx/v1/memories?query=&top_k=` |
| forget | `forget` | `DELETE /cx/v1/memories?memory_id=` |
| usage | | `GET /cx/v1/usage` |

Admin routes are under `/cx/v1/admin` ([observability](../administrator/observability.md), [versions](versions.md), [console](../administrator/console.md)). Signed webhooks go to `POST /cx/v1/hooks/{space_id}` ([connectors](connectors.md#re-sync-on-a-webhook)).

## Call it

```bash
TOKEN=$(cx token dev-assistant --group engineering)   # local development
curl -s localhost:8080/cx/v1/health
curl -s localhost:8080/cx/v1/capabilities -H "Authorization: Bearer $TOKEN"
curl -s localhost:8080/cx/v1/search -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"query": "how do I roll back a deployment?"}'
```

Every call needs a bearer token except `health`, the OpenAPI pages, the discovery documents and signed webhooks.

## Errors

Errors are RFC 9457 problem details (`application/problem+json`) with a stable `code` and `request_id`. The `error` member repeats them for older clients.

```json
{"type": "about:blank", "title": "Forbidden", "status": 403,
 "detail": "space 'finance' is not accessible", "code": "forbidden", "request_id": "req_5c1e",
 "error": {"code": "forbidden", "message": "space 'finance' is not accessible", "request_id": "req_5c1e"}}
```

| Code | Status |
|---|---|
| `invalid_request` | 400 |
| `unauthenticated` | 401, with `WWW-Authenticate` |
| `forbidden` | 403 |
| `not_found` | 404 |
| `rate_limited` | 429, with `Retry-After` |
| `internal` | 500 |
| `unavailable` | 503 |

See [Flags and errors](../reference/flags-and-errors.md).

## Standards

| Concern | Standard |
|---|---|
| Errors | RFC 9457 problem details |
| Authentication | Tokens the gateway issues: opaque `cx_` tokens or signed JWTs (RFC 7519), keys at `/.well-known/jwks.json` (RFC 7517); delegation uses RFC 8693 `act` |
| OAuth for apps | OAuth 2.1 authorization server: metadata (RFC 8414), dynamic registration (RFC 7591), PKCE, revocation (RFC 7009), device authorization (RFC 8628) |
| Auth challenges | RFC 6750 Bearer challenge; RFC 9728 metadata at `/.well-known/oauth-protected-resource` |
| Rate limits | `Retry-After` (RFC 9110) |
| Tracing | W3C Trace Context: spans join the caller's `traceparent` |
| API description | OpenAPI 3.1 |
| Webhooks | Standard Webhooks, or GitHub's `X-Hub-Signature-256` |
| Events | CloudEvents 1.0 on NATS |

Unknown top-level request fields are ignored. Unknown `filters` and `retrieval` keys are rejected. NUL bytes are refused.

## Discovery

`GET /.well-known/context-provider` is public and names the version, REST base, bindings and endpoints. `capabilities` adds the operations, search modes and limits.

## Check conformance

```bash
pip install "contextgw[conformance]"
cx conformance http://localhost:8080 --token "$TOKEN" --restricted-token "$NARROWER_TOKEN"
```

See [Conformance](../developers/conformance.md).
