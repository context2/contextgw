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

## Issue agent tokens through the IdP

With `identity.provider` set to an admin client of the gateway's own (`client_id` and `client_secret` as `env:` references, plus the `scope` that allows client registration), the console's **Connect, Issue token** registers one OAuth client per agent at the IdP with Dynamic Client Registration (RFC 7591) and gets its token with the client credentials grant. The gateway records which client is which agent, with its groups and scopes, so a token from that client is that agent; revoking it in **Settings, Tokens** deletes the client at the IdP and refuses its tokens at once. The token and registration endpoints come from the issuer's discovery metadata, or set `token_url` and `registration_url`. See IDENTITY.md in the repository for Asgardeo's settings.

## Admins

```yaml
admin: [group:platform-admins]   # may call the admin API and use the console
```

An empty list closes the admin API.

## Client discovery

An unauthenticated request gets `401` with `WWW-Authenticate: Bearer resource_metadata="..."`, plus `error="invalid_token"` if a token was sent. `/.well-known/oauth-protected-resource` (and `/mcp` under it) returns RFC 9728 metadata naming the issuer as the authorization server. MCP clients use this to find where to sign in.

## On Kubernetes

The image's `values.yaml` uses the local development key set. Before production, put your own `values.yaml` in a ConfigMap, mount it and set `GATEWAY_VALUES` to it. Relative paths still resolve against `/app`. See [Kubernetes](../installation/kubernetes.md).

## Change it from the console

The console can edit issuer, audience, key set and admin grants (`PUT /cx/v1/admin/console/guardrails/settings`). A change that would refuse your own token or remove your admin access is rejected. Saved settings replace the starting ones at startup.
