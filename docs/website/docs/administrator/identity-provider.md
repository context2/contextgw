---
title: Identity
---

Context Gateway validates every token itself (signature, issuer, audience, expiry), even behind a gateway. It keeps no directory of agents, users or groups: identity comes only from the signed token, never from headers. Manage identities wherever tokens are issued.

## The issuer

The gateway is its own issuer. It signs the tokens its agents use with a key it makes on first use (`.cx/private.pem` and `.cx/jwks.json`), and verifies them with the same key set. Nothing needs configuring: the issuer is named `contextgw` (or the value of `identity.resource`, the gateway's public URL, when you set it), the audience is `cx`, and the keys sit beside `values.yaml`. Set `issuer`, `audience` or `jwks` in an `identity` block only to override them, for example when an AI gateway in front checks them.

```yaml
identity:
  resource: https://cx.example.com   # the gateway's public URL, when behind a proxy; also the issuer's name
  token_registry: postgres           # see Tokens: one registry for every replica
```

Tokens issued under the older default name `https://dev.local` keep working for now.

:::danger
Anyone who can read `private.pem`, or run commands where it lives, can mint a token with any identity, including an admin. Keep it out of images and repositories, mount it as a secret, and share one key set between replicas.
:::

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

## An identity provider (deprecated)

`identity.provider` still trusts a second issuer (`issuer`, `jwks`, optionally `audience`) beside the gateway's own, and a warning is logged at startup. It goes in 0.6.0: the gateway then accepts only its own tokens, and people sign in through an OpenID Connect application instead (see the SSO plan in the issue tracker). Creating agents at a provider (`client_id`, `client_secret`, `owner` and the rest) is already removed: agents are created here, with `cx token` or the console's Connect page.

## Admins

```yaml
admin: [group:admins]   # may call the admin API and use the console
```

An empty list closes the admin API.

## Client discovery

An unauthenticated request gets `401` with `WWW-Authenticate: Bearer resource_metadata="..."`, plus `error="invalid_token"` if a token was sent. `/.well-known/oauth-protected-resource` (and `/mcp` under it) returns RFC 9728 metadata naming the issuer as the authorization server.

## On Kubernetes

The image's key set is made on first start and kept on `/data`. Mount one shared key set for every replica as a secret, and set `GATEWAY_VALUES` to your own `values.yaml` in a ConfigMap. See [Kubernetes](../installation/kubernetes.md).

## Change it

The issuer, audience and key set are set in `values.yaml` only; the console never changes them. The console can edit admin grants (`PUT /cx/v1/admin/console/guardrails/settings`), and refuses a change that would remove your own admin access.
