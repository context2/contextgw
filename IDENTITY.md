# Identity

Every call to Context Gateway carries a bearer token that this gateway issued and signed. The gateway checks the
token itself (signature, issuer, audience, expiry) and reads who is calling from its claims. It keeps no list of
agents, users or groups of its own: an agent is whatever its token says it is.

There is one issuer, the gateway's own. You do not configure it: the defaults are the configuration.

| | Default |
|---|---|
| Issuer | `contextgw`, or `identity.resource` when you set the gateway's public URL |
| Audience | `cx` |
| Keys | `.contextgw/private.pem` and `.contextgw/jwks.json`, made on first use |

## 1. The claims the gateway reads

| Claim | Required | Becomes |
|---|---|---|
| `iss` | yes | The gateway's issuer |
| `aud` | yes | The audience |
| `exp` | yes | Expired tokens are refused |
| `sub` | yes | The caller: grant it as `agent:<sub>` |
| `groups`, `roles` | no | Each entry is a `group:<name>` grant; `role:<name>` entries are roles |
| `org` | no | The one organization the token belongs to; `root` when absent. Admins reach every organization |
| `act.sub` or `on_behalf_of` | no | The user an agent acts for: grant it as `user:<name>` |
| `scope` or `scp` | no | `cx:search`, `cx:read`, `cx:write`, `cx:spaces`, `cx:admin`, `cx:*` set what the token may do |

Signatures must be `RS256`, `RS384`, `RS512`, `ES256`, `ES384` or `PS256`. Unsigned and HMAC (`HS256`) tokens are
refused.

## 2. Issue tokens

```bash
.venv/bin/cx token dev-assistant --group engineering            # an agent
.venv/bin/cx token dev-assistant --act alice                    # an agent acting for alice
.venv/bin/cx token search-bot --group engineering --scope cx:search
.venv/bin/cx token me --group admins --ttl 28800                # a console admin
```

A token is `cx_` and 32 random characters; the gateway keeps only its hash, with who it is for and until when, so
it can be listed, renewed and revoked. Add `--jwt` for a signed JWT, which the AI gateway stacks (Kong, agentgateway,
WSO2) need because they verify the signature themselves. In the console, **Connect** issues an agent token (shown
once), and **Settings, Tokens** lists, renews and revokes them.

Anyone who can read `private.pem` can mint any token, admin included, so keep it out of images and repositories, and
give every replica the same key set.

## Signing keys

One private key signs the tokens, so it can be rotated and retired without a restart:

```bash
cx keys list                # every key, newest first, with its age and which one signs
cx keys rotate              # a new key signs from now on; the earlier ones still verify
cx keys retire <kid>        # remove an old key once its tokens have expired
```

`rotate` adds a key and leaves the old ones in `jwks.json`, so tokens signed before still verify. `retire` removes a key
and deletes its private half; it says how many live tokens were signed with it and refuses (without `--force`) while
there are some, and it refuses to retire the key that signs. Both are written to the audit log. The gateway reads the
key set when it changes, and its health shows `signing key: old (N days)` once the signer is 180 days old. With several
replicas, mount one key directory (a secret) on all of them and rotate there. The public keys are published at
`/.well-known/jwks.json`, so an AI gateway in front can fetch them instead of mounting a file.

## 3. Admins

```yaml
admin: [group:admins]   # may call the admin API and use the console
```

## 4. People sign in with single sign-on

People reach the console through an OpenID Connect application (`identity.sso`), not by pasting a token. The gateway
checks the provider's ID token once, at the callback, and issues the person a session token of its own, so the
provider's tokens are never accepted by the API. See the console page of the docs for the settings, the role mapping
and the first-install link (`cx console-link`).

## 5. No other issuer

The gateway accepts only its own tokens. `identity.provider` and a remote `identity.jwks` (a URL, or `auto`) stop
startup with a message that says so. Agents that had tokens at an identity provider are issued new ones here, with
`cx token` or the console's Connect page: their groups, scopes and organization are in the token, so they carry over.
An identity provider is for people, through `identity.sso` above, and for MCP clients, which register with the gateway
and sign people in through it (the gateway is an OAuth authorization server).

## 6. Behind an AI gateway

An AI gateway in front can check the signature and claims itself. Its issuer is `contextgw` (or your
`identity.resource`), its audience `cx`, and its keys the gateway's `jwks.json`. Issue its tokens with `--jwt`.
See [AI gateways](https://contextgw.cxt2.xyz/docs/userguide/ai-gateways).
