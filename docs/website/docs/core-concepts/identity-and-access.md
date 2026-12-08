---
title: Identity and access
---

Every call needs a bearer token (`Authorization: Bearer <JWT>`), even behind a gateway. `cx` validates it itself and takes identity only from the signed token, never from headers.

## Public endpoints

These need no bearer token: `GET /cx/v1/health`, the discovery document, the A2A agent card, the protected resource metadata, and the OpenAPI document and docs page. Webhooks (`POST /cx/v1/hooks/{space_id}`) authenticate with an HMAC signature instead.

## Token validation

| Check | Rule |
|---|---|
| Algorithms | `RS256`, `RS384`, `RS512`, `ES256`, `ES384`, `PS256` (asymmetric only) |
| Required claims | `exp`, `sub`, `aud`, `iss` |
| Issuer and audience | Must match `identity.issuer` and `identity.audience` |
| Keys | `identity.jwks`: a local JWKS file, a JWKS URL, or `auto` (OpenID Connect Discovery, then RFC 8414 metadata; the metadata must name the issuer exactly) |
| Key rotation | A key set from a URL is cached for 5 minutes and refetched for an unknown `kid`; a key file is reread when it changes |
| Revocation | Tokens signed with the local key set can be revoked from the console. Revoke identity-provider tokens at the provider |

An unauthenticated request gets HTTP 401 with a `WWW-Authenticate: Bearer` challenge that points to the RFC 9728 resource metadata, so MCP clients can discover how to sign in. Set `identity.resource` to the public URL when behind a proxy.

`cx` keeps no directory of agents, users or groups. Manage identities wherever tokens are issued: your identity provider, or `cx token` and the console when `cx` signs its own. See [Identity provider](../administrator/identity-provider.md) and [Tokens](../administrator/tokens.md).

## Claims and grants

| Grant | Matches |
|---|---|
| `agent:<name>` | `sub` |
| `user:<name>` | `act.sub` (RFC 8693 token exchange), or `on_behalf_of` |
| `group:<name>` | Each entry of `groups`, and each plain entry of `roles` |
| `role:<name>` | Each entry of `roles` written as `role:<name>` |
| `*` | Any authenticated caller |

Group and role claims can only produce `group:` and `role:` grants. A claim cannot name an agent or a user. A malformed identity claim rejects the whole token.

## Delegation is an intersection

When a token names a user, two checks must both pass:

```mermaid
flowchart TB
    R[Access list on a space or document] --> A{"Does it name<br/>agent:sub or * ?"}
    R --> U{"Does it name user:sub,<br/>one of the token's groups or roles, or * ?"}
    A -->|yes| AND{both}
    U -->|yes| AND
    AND --> OK[Allowed]
    A -->|no| NO[Denied]
    U -->|no| NO
```

Without a user, the agent's name, groups, roles and `*` are matched together.

:::caution
With delegation, the token's groups and roles count for the **user** side only. The agent side must match `agent:<name>` or `*`. A space that grants only `group:finance` is therefore not readable by any agent acting for a user. Add the agent, for example `read: [group:finance, agent:finance-assistant]`.
:::

## Three layers of authorization

1. **Space grants.** `read` decides who may enter a space. Writing needs both `read` and `write`.
2. **Policy engine (optional).** With `policy: {type: opa, url: ...}`, grants are checked first and Open Policy Agent can only narrow them.
3. **Document access lists.** `acl.read` narrows access further inside a space. The store applies it inside every query, before anything is ranked.

```yaml
spaces:
  engineering:
    read: [group:engineering, agent:dev-assistant]
    write: [group:engineering]
```

A document with no access list of its own is readable by everyone who may read its space.

### Where document access lists come from

| Source | Access list |
|---|---|
| Folder and upload sources | Front-matter `acl`, else the connector's `acl` option, else everyone in the space |
| Confluence | The page's read restrictions (groups and users), else the connector's `acl`, else everyone in the space |
| SharePoint and OneDrive | Each file's permissions: Entra groups, mapped SharePoint groups and users. Sharing links only with `links: true`. Files with no mappable permission are skipped |
| Google Drive | Each file's permissions: users, groups, and discoverable domain or public sharing. Files with no mappable permission are skipped |
| Zendesk | Everyone in the space for public articles, else the grants mapped from the article's user segments. Unmapped articles are skipped |
| ServiceNow | Everyone in the space when no criteria apply, else the grants mapped from the article's or knowledge base's read criteria. Unmapped articles and articles with "cannot read" criteria are skipped |
| S3 and compatible storage | The connector's `prefixes` (longest match), else its `acl`, else everyone in the space |
| GitHub, GitLab, Jira, Notion, Slack, websites and JSON | The connector's `acl` option, else everyone in the space. `github-issues` requires `acl` for a private repository |
| `ingest` and NATS | The `acl` in the message, default `*` |

:::note
The Confluence connector reads the restrictions listed on each page itself. Verify how restrictions inherited from parent pages behave in your Confluence before relying on them, and set a connector `acl` or space grants as a backstop.
:::

`cx.yaml` is read at startup, so restart after editing grants there. Grant changes made in the console apply at once. Permission changes in a source system apply at the next sync.

## Open Policy Agent

The bundled policy is in `deploy/opa/cx.rego`. It allows everything the grants allow, except:

- agents listed in `data.cx.blocked_agents`
- writes to spaces listed in `data.cx.read_only_spaces`

The input is `agent`, `user`, `groups`, `space` and `action`, plus `trust` for spaces not marked `internal`.

OPA fails closed. Only a literal `true` allows. An error, timeout or other answer denies. Answers are cached for 30 seconds per principal and space, and after three failures in a row `cx` denies without waiting for 10 seconds. If `OPA_URL` is not set, space grants decide alone. See [Policy](../administrator/policy.md).

## Hiding what you cannot see

- Unknown and forbidden spaces get the same `forbidden` error.
- A document or chunk you cannot read is `not_found`.
- `list_spaces` returns only readable spaces, and document counts include only readable documents.
- Hidden documents never affect results, order, scores or corpus statistics.

## Administrators

The `admin` grants in `cx.yaml` decide who may call the admin API (`/cx/v1/admin/*`) and use the console. The default is:

```yaml
admin: [group:admins]
```

With an empty list, admin access is closed. Admin rights are separate from space grants: an admin token does not by itself make `search` return a space's content. The console's administration views, however, let admins list and read documents in any space, and those reads are audited. Admin and console operations are exempt from agent rate limits and quotas.

## Development tokens

With a local key set, `cx token` mints tokens:

```bash
.venv/bin/cx token console-admin --group admins          # console and admin API
.venv/bin/cx token dev-assistant --group engineering     # an agent in a group
.venv/bin/cx token dev-assistant --act alice             # an agent acting for a user
```

Tokens last one hour unless you pass `--ttl <seconds>`.

:::danger
The local key set is for development. Anyone who can read the private key can mint any identity. In production, point `identity` at your identity provider.
:::

## Paths that carry no caller token

- **NATS ingestion** relies on NATS credentials. Anyone allowed to publish on `cx.ingest` can write to or delete from any configured space.
- **Webhooks** rely on the shared secret, and only trigger a re-sync.
