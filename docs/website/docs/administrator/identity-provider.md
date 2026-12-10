---
title: Identity provider
---

Context Gateway validates every token itself (signature, issuer, audience, expiry), even behind a gateway. It keeps no directory of agents, users or groups: identity comes only from the signed token, never from headers. Manage identities wherever tokens are issued.

## Configure

```yaml
identity:
  issuer: https://idp.example.com/realms/acme   # must equal the token's iss
  audience: cx                                  # must be in the token's aud
  jwks: auto                                    # auto | a JWKS URL | a local key file
  resource: https://cx.example.com              # public URL, when behind a proxy
```

| `jwks` | Keys come from |
|---|---|
| `auto` (default if omitted) | Discovery from the issuer: OpenID Connect Discovery, then RFC 8414. The metadata must name the issuer exactly |
| `https://.../jwks.json` | That URL. Cached for 5 minutes and refetched on an unknown `kid` |
| A file path | That file, re-read when it changes. Used for the [local development keys](tokens.md) |

If the configuration file has no `identity` section, the local development defaults apply (`https://dev.local`, audience `cx`, `.cx/jwks.json`).

Outbound TLS trusts the operating system's certificate store, so company CAs and proxies work.

## Token requirements

- A JWT signed with `RS256`, `RS384`, `RS512`, `ES256`, `ES384` or `PS256`. Unsigned and HMAC tokens are refused.
- Required claims: `iss`, `aud`, `exp`, `sub`.
- A present but malformed `act`, `on_behalf_of`, `groups` or `roles` claim rejects the token.

| Grant | Token claim |
|---|---|
| `agent:<name>` | `sub` |
| `user:<name>` | `act.sub` (RFC 8693 token exchange), or `on_behalf_of` |
| `group:<name>` | each entry of `groups`, and each plain entry of `roles` |
| `role:<name>` | each entry of `groups` or `roles` written as `role:<name>` |

`groups` and `roles` must be lists of non-empty strings.

An example payload for an agent acting for a user:

```json
{"iss": "https://idp.example.com/realms/acme", "aud": "cx", "sub": "dev-assistant",
 "act": {"sub": "alice"}, "groups": ["engineering"], "exp": 1796428800}
```

## Your IdP beside the default issuer

`identity.provider` adds a second trusted issuer: `issuer`, `jwks` (default `auto`) and optionally `audience` (default `identity.audience`). The default issuer stays trusted, so `cx token`, earlier agents and existing admin tokens keep working. Each token is checked against the issuer it names, with that issuer's keys, so one issuer's token never passes as the other's.

## Issue agent tokens through the IdP

With the client of a standard OpenID Connect application at WSO2 Identity Platform or Asgardeo under `identity.provider` (`client_id` and `client_secret` as `env:` references, the `redirect_uri` registered on it, the `owner` of the agents, and the `internal_agent_mgt_*` scopes as `scope`), the console's **Connect, Issue token** creates the agent at the IdP with its Agents API (`POST /scim2/Agents`) and signs it in with its agent ID and secret through the application (app-native authentication, then the authorization code grant with PKCE). The agent gets one token, `GATEWAY_TOKEN`, as from the default issuer; the agent secret is never stored. The gateway records which IdP agent is which agent here, with its groups and scopes, so a token for that agent is that agent. In **Settings, Tokens**, renewing sets a new agent secret, gets a new token and refuses the earlier ones; revoking deletes the agent at the IdP and refuses its tokens at once. The application needs the Code and Client Credential grants and App-Native Authentication. Its endpoints are found from an issuer ending in `/oauth2/token`, or set `token_url`, `authorize_url`, `authn_url` and `scim_url`; `agent_scope` sets the scopes asked for in agents' tokens. See IDENTITY.md in the repository for Asgardeo's steps.

## Admins

```yaml
admin: [group:admins]   # may call the admin API and use the console
```

An empty list closes the admin API.

## Client discovery

An unauthenticated request gets `401` with `WWW-Authenticate: Bearer resource_metadata="..."`, plus `error="invalid_token"` if a token was sent. `/.well-known/oauth-protected-resource` (and `/mcp` under it) returns RFC 9728 metadata naming the issuer as the authorization server. MCP clients use this to find where to sign in.

## On Kubernetes

The image's `values.yaml` uses the local development key set. Before production, put your own `values.yaml` in a ConfigMap, mount it and set `GATEWAY_VALUES` to it. Relative paths still resolve against `/app`. See [Kubernetes](../installation/kubernetes.md).

## Change it

Issuer, audience, key set and the identity provider are set in `values.yaml` only; the console shows them and never changes them. The console can edit admin grants (`PUT /cx/v1/admin/console/guardrails/settings`), and refuses a change that would remove your own admin access.
