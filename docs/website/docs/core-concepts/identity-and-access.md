---
mdx:
  format: mdx
title: Identity and access
---

import Diagram from '@site/src/components/Diagram';

Every call needs a bearer token (`Authorization: Bearer <token>`), even behind a gateway. The gateway validates it itself and takes identity only from the token, never from headers.

## Public endpoints

These need no bearer token: `GET /cx/v1/health`, the discovery document, the A2A agent card, the protected resource metadata, and the OpenAPI document and docs page. Webhooks (`POST /cx/v1/hooks/{space_id}`) authenticate with an HMAC signature instead.

## Token validation

| Check | Rule |
|---|---|
| Token kinds | A short opaque token (`cx_` and 32 characters), looked up by its hash, or a JWT the gateway signed |
| JWT algorithms | `RS256`, `RS384`, `RS512`, `ES256`, `ES384`, `PS256` (asymmetric only) |
| JWT required claims | `exp`, `sub`, `aud`, `iss` |
| Issuer and audience | The gateway's own: `contextgw` (or `identity.resource`) and `cx`; set by the gateway, not in `values.yaml` |
| Keys | The gateway's own key set, rotated with `cx keys`; a key file is reread when it changes |
| Revocation | Tokens can be revoked from the console, and are refused on their next request |

An unauthenticated request gets HTTP 401 with a `WWW-Authenticate: Bearer` challenge that points to the RFC 9728 resource metadata, so MCP clients can discover how to sign in. Set `identity.resource` to the public URL when behind a proxy.

The gateway keeps no directory of agents or groups. It accepts only its own tokens, issued with `cx token`, the console, sign-in for people, and OAuth for MCP clients. See [Identity](../administrator/identity-provider.md) and [Tokens](../administrator/tokens.md).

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

<Diagram name="access" />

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
| S3 and compatible storage | The connector's `prefixes` (longest match), else its `acl`, else everyone in the space |
| GitHub, GitLab, Jira, Notion, Slack, websites and JSON | The connector's `acl` option, else everyone in the space. `github-issues` requires `acl` for a private repository |
| `ingest` and NATS | The `acl` in the message, default `*` |

:::note
The Confluence connector reads the restrictions listed on each page itself. Verify how restrictions inherited from parent pages behave in your Confluence before relying on them, and set a connector `acl` or space grants as a backstop.
:::

`values.yaml` is read at startup, so restart after editing grants there. Grant changes made in the console apply at once. Permission changes in a source system apply at the next sync.

## Open Policy Agent

The bundled policy is in `deploy/opa/contextgw.rego`. It allows everything the grants allow, except:

- agents listed in `data.contextgw.blocked_agents`
- writes to spaces listed in `data.contextgw.read_only_spaces`

The input is `agent`, `user`, `groups`, `space` and `action`, plus `trust` for spaces not marked `internal`.

OPA fails closed. Only a literal `true` allows. An error, timeout or other answer denies. Answers are cached for 30 seconds per principal and space, and after three failures in a row the gateway denies without waiting for 10 seconds. If `OPA_URL` is not set, space grants decide alone. See [Policy](../administrator/policy.md).

## Hiding what you cannot see

- Unknown and forbidden spaces get the same `forbidden` error.
- A document or chunk you cannot read is `not_found`.
- `list_spaces` returns only readable spaces, and document counts include only readable documents.
- Hidden documents never affect results, order, scores or corpus statistics.

## Roles

A role decides what a person or token may manage in the console and the admin API. Apart from the admin exception below, a role never opens a space: grants decide what is read.

| Role | May |
|---|---|
| `member` | Issue tokens (never wider than their own groups) and run the agents they issued, and see their own profile and Playground |
| `developer` | Everything a member may, plus every agent and its memories, the Apps page, and, on spaces they may write: create spaces, connect sources, upload files and manage people |
| `admin` | Everything: every space and its settings, Users, Guardrails, Access, Audit Log, Traces, Quality, Models, Runtime, Plugins, and listing and revoking every token |

People get a role at sign-in from their provider roles: `admin` or `developer` (and the older `owner`, counted as `admin`) gives that role, anyone else is a `member`. Roles are managed only at the provider and read again at every sign-in. A token is an admin when it is made with `cx token --role admin`. A token with no role has no console permissions.

An admin may use every space, even one that grants them nothing. Results reached only through the admin role carry the `admin_override` flag, and the audit record lists the spaces used that way. Admin and console operations are exempt from agent rate limits and quotas.

## Development tokens

With the gateway's local key set, `cx token` mints tokens:

```bash
cx token me --role admin                        # console and admin API
cx token dev-assistant --group engineering      # an agent in a group
cx token dev-assistant --act alice              # an agent acting for a user
```

Tokens last one hour unless you pass `--ttl <seconds>`.

:::danger
Anyone who can read the private key can mint any identity. Keep it in a secret and out of images.
:::

## Paths that carry no caller token

- **NATS ingestion** relies on NATS credentials. Anyone allowed to publish on `cx.ingest` can write to or delete from any configured space.
- **Webhooks** rely on the shared secret, and only trigger a re-sync.
