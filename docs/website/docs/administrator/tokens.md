---
title: Tokens
---

Every call to Context Gateway, and every console sign-in, needs a bearer token. For local development, the gateway signs tokens with its own key set. A production deployment should take OAuth 2.0 tokens from your [identity provider](identity-provider.md).

## Local key set

When `identity.jwks` names a local file that does not exist, any `cx` command creates the key pair beside it (`.cx/private.pem` and `.cx/jwks.json`).

:::warning
Anyone who can read `private.pem`, or run commands where it lives, can mint a token with any identity, including an admin.
:::

Run the commands below from the repository root, after:

```bash
python3 -m venv .venv && .venv/bin/pip install -e .
```

## Token format

Tokens issued here are short and opaque, like an API key:

```text
cx_QZz1h9tIJltHmzDFzwuf96tN5NR9zFxy
```

They are `cx_` and 32 random characters. The gateway keeps only the token's SHA-256 hash in `tokens.json` beside the key set, together with its subject, groups, scopes, user, organization and expiry, so a revoked or expired token is refused on its next request. Tokens from an [identity provider](identity-provider.md) stay signed JWTs and are checked as before, and JWTs this gateway issued earlier keep working until they expire.

With more than one replica, the registry must be shared. Set `identity.token_registry: postgres` and the registry is a `contextgw_tokens` table in your PostgreSQL instead of `tokens.json`: an issue, a revoke or a use is then seen by every replica at once. Tokens already in `tokens.json` are imported the first time it is used. With the default `file` registry, a change reaches another replica when `tokens.json` does (a few seconds with `BLOB_URL`). Use an identity provider for production.

The registry also records when and from which address each token was last used (at most once a minute per token), and the console's Tokens page shows it, so idle tokens are easy to find and revoke.

## Admin token for the console

```bash
.venv/bin/cx token me --group admins
make token ADMIN=me TTL=28800        # the same, for 8 hours
```

Open `http://localhost:8080/console` and paste the token. It works because `values.yaml` names the admins:

```yaml
admin: [group:admins]   # may call the admin API and use the console
```

Any token carrying a grant on that list is an admin. If you change the list, mint with a matching `--group`. `me` is only the token's subject; any name works. The console must be [built and enabled](console.md).

## Agent token

```bash
TOKEN=$(.venv/bin/cx token dev-assistant --group engineering)
curl -s localhost:8080/cx/v1/search -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"query": "how do I roll back a deployment?"}'
```

The token sees only spaces whose `read` grants match its subject (`agent:dev-assistant`) or groups (`group:engineering`).

## Agent acting for a user

```bash
TOKEN=$(.venv/bin/cx token dev-assistant --act alice)
```

The agent then sees only what both it and `alice` may read. With `--act`, `--group` names the user's groups; the agent must be granted as `agent:dev-assistant` or `*`. See [Delegated access](../tutorials/delegated-access.md).

## Limit what a token can do

```bash
.venv/bin/cx token search-bot --group engineering --scope cx:search
```

| Scope | Allows |
|---|---|
| `cx:search` | Search, augment, list spaces and capabilities |
| `cx:read` | The above, plus reading documents, graph, tables and memories |
| `cx:write` | Ingest, delete, remember and forget |
| `cx:spaces` | Create spaces, and connect, disconnect and try sources on spaces it may write to, over MCP, REST, an AI Gateway or A2A |
| `cx:admin` | Everything the token's grants allow, including admin operations |
| `cx:*` | Every permission above |

Repeat `--scope` to combine them. A token with no `cx:` scope may search, read and write, and creates spaces only
when its grants make it an admin. The console's Connect page sets these as the token's permissions, and the Agents page
shows each agent's. Scopes only narrow: space grants and document access lists still apply.

## Limits per token

`limits.token_rate_per_minute` limits every token issued here; `cx token --rate 60` (or `rate_per_minute` when issuing in the console) gives one token its own limit. A leaked token can then be throttled without touching the agent's other tokens. A caller over its limit gets `rate_limited` with a `Retry-After` header.

## Options

| Option | Meaning |
|---|---|
| `<sub>` | Who the token is for, such as `dev-assistant` (required) |
| `--group <name>` | A group; repeatable |
| `--act <user>` | The end user the agent acts for |
| `--scope <scope>` | Limit what the token can do; repeatable |
| `--ttl <seconds>` | Lifetime; default `3600` |
| `--rate <n>` | This token's requests per minute, over the gateway's `token_rate_per_minute` |
| `--jwt` | A signed JWT instead of a short token, for [AI gateways](../userguide/ai-gateways.md) that verify the signature |

When the console signs you out or calls start failing as unauthorized, mint a new token, or pass a longer `--ttl`:

```bash
.venv/bin/cx token me --group admins --ttl 86400              # one day
```

`cx token` is for a local key set only. Do not use it when `identity.jwks` is a URL or `auto`.

## In containers

```bash
docker compose -f deploy/compose.yaml exec provider cx token me --group admins
kubectl -n contextgw exec deploy/contextgw -- cx token me --group admins --ttl 3600
```

## Issue and revoke in the console

With a local `identity.jwks`, admins can issue agent tokens on the Connect page, and list, renew and revoke them on the Settings page. A token is shown once and never stored. New tokens last a week by default, and the Tokens page marks one that is within three days of expiring with a Soon badge, so a renewal is never a surprise.

| Endpoint | Purpose |
|---|---|
| `GET /cx/v1/admin/console/connect` | Whether tokens can be issued here, plus issuer and audience |
| `POST /cx/v1/admin/console/tokens` | Issue: `subject`, `groups` (up to 20), `act`, `ttl_hours` (1 to 8760, default 168, a week; 0 never expires), `rate_per_minute` |
| `GET /cx/v1/admin/console/tokens` | List issued tokens: `active`, `expired` or `revoked` |
| `POST /cx/v1/admin/console/tokens/{id}/revoke` | Refuse the token from its next request |
| `POST /cx/v1/admin/console/tokens/{id}/renew` | Issue a replacement (`ttl_hours`, as on issue) and revoke the old one |

These calls are admin-only and audited. Tokens issued locally (CLI or console) are recorded in `tokens.json` beside the key set by id and hash, never the token itself. Agents the console created at your identity provider are recorded in `idp-agents.json` beside the audit log, and renew and revoke the same way. Revoke any other identity provider token at the provider.
