---
title: Flags and errors
---

## Flags

Results, documents and some other responses carry a `flags` list. Clients must accept flags they do not know.

| Flag | Meaning | Raised by |
|---|---|---|
| `possible_prompt_injection` | Content resembles an instruction to the model. The text is not changed | `prompt-injection-scan`, `injection-classifier` |
| `secret_redacted` | Credentials were removed | `secrets-redaction` |
| `pii_redacted` | Personal data was removed | `pii-redaction`, `network-pii`, `presidio-pii` |
| `hidden_text_removed` | Zero-width, Unicode tag or bidi control characters were removed | `invisible-text` |
| `markup_removed` | HTML comments, scripts, styles or hidden elements were removed | `markup-sanitizer` |
| `link_neutralized` | An external image, script URL or payload-carrying link was removed | `exfiltration-links` |
| `term_redacted` | A configured term or pattern was removed | `denylist` |
| `truncated` | Content was cut to fit `token_budget` | result assembly |
| `unsafe_content` | A safety classifier judged the text harmful | `safety-classifier` |
| `safety_unchecked` | The safety classifier did not answer and `fail_open` is set | `safety-classifier` |
| `guardrail_unchecked` | A remote guardrail did not answer and `fail_open` is set | `remote` |
| `ungrounded_claim` | A model reply makes a claim the context does not support | `llm.grounding` |
| `grounding_unchecked` | Grounding of a reply could not be judged | `llm.grounding` |

:::warning
Detectors can be evaded. Never treat a flag, or its absence, as a security boundary. Treat all retrieved content as
untrusted data.
:::

Flags raised on a chat passthrough reply are returned in the `X-CX-Flags` header, comma-separated, and written to the
audit log.

## Error format

Errors use problem details (RFC 9457), `application/problem+json`, with a stable `code` and the `request_id`.

```json
{
  "type": "about:blank",
  "title": "Forbidden",
  "status": 403,
  "detail": "space 'finance' is not accessible",
  "code": "forbidden",
  "request_id": "req_5c1e2a7b9d04",
  "error": {"code": "forbidden", "message": "space 'finance' is not accessible", "request_id": "req_5c1e2a7b9d04"}
}
```

Branch on `code`. The `error` member repeats the older CXI 0.3 shape and is deprecated.

## Error codes

| Code | HTTP | Meaning |
|---|---|---|
| `invalid_request` | 400 | Malformed request, unknown filter or unsupported value |
| `unauthenticated` | 401 | Missing or invalid token, or invalid webhook signature |
| `forbidden` | 403 | The caller is not authorised for the requested scope |
| `not_found` | 404 | Unknown document, chunk or memory. Also used to hide items the caller may not read |
| `rate_limited` | 429 | A rate limit or daily token quota was reached |
| `internal` | 500 | Unexpected error |
| `unavailable` | 503 | A backend or required dependency is unavailable |

## Common messages

| Message | Code | What to check |
|---|---|---|
| `missing bearer token` | `unauthenticated` | Send `Authorization: Bearer <token>` |
| `invalid token: ...` | `unauthenticated` | Signature, `iss`, `aud`, expiry, required claims, or the token was revoked |
| `space '...' is not accessible` | `forbidden` | The space is unknown or you may not read it. Both give the same answer |
| `space '...' is not writable` | `forbidden` | The space's `write` grants |
| `admin access required` | `forbidden` | The caller must be an admin: a person with the provider role `admin`, or a token minted with `cx token --role admin`, and not limited away from `cx:admin` |
| `the role of this caller lacks the permission ...` | `forbidden` | The caller's role (`admin`, `developer` or `member`) does not hold the named permission |
| `no write access to space '...'` | `forbidden` | A developer changes only spaces they may write |
| `invalid token: token revoked` | `unauthenticated` | The token was revoked or has been replaced |
| `document '...' not found` | `not_found` | The id, and your read access |
| `mode '...' is not supported; available: [...]` | `invalid_request` | `vector` and `hybrid` need an embedding model |
| `query failed: ...` | `invalid_request` | The SQL must be a single read-only `SELECT` |
| `more than N requests per minute` | `rate_limited` | `limits.rate_per_minute` |
| `more than N requests per minute for this user` | `rate_limited` | `limits.user_rate_per_minute` |
| `the daily quota of N tokens is used up` | `rate_limited` | `limits.tokens_per_day`; see `GET /cx/v1/usage` |
| `chat passthrough is not configured (llm.upstream)` | `not_found` | Set `llm.upstream` |
| `this feature needs llm.upstream in values.yaml` | `unavailable` | Set `llm.upstream` |
| `the safety classifier did not answer` | `unavailable` | The classifier endpoint, or `fail_open` |
| `the remote guardrail did not answer` | `unavailable` | The guardrail endpoint, or `fail_open` |
| `installing modules from the console is turned off on this gateway` | `forbidden` | `console.allow_install` |

## Headers

| Header | Sent with | Meaning |
|---|---|---|
| `WWW-Authenticate` | 401 | Bearer challenge with `resource_metadata` (RFC 9728), plus `error="invalid_token"` when a token was sent |
| `Retry-After` | 429 | Seconds until the caller may retry |
| `X-Request-Id` | `augment`, chat passthrough | The request id |
| `X-CX-Flags` | chat passthrough | Flags raised on the model's reply |

## Errors by binding

| Binding | Shape |
|---|---|
| REST | The problem body with the HTTP status above |
| MCP | A tool or resource error carrying the same JSON body. A missing or invalid token fails at the HTTP layer with 401 |
| A2A | JSON-RPC errors: `-32700` parse error, `-32600` invalid request, `-32601` method not found, `-32602` for `invalid_request`, `-32000` for other gateway errors, with the problem body as `data` |
| NATS ingest | The reply message carries the problem body |

Request validation failures are reported as `invalid_request` with status 400.
