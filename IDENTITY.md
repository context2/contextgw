# Identity: connect an identity provider and issue tokens

Every call to Context Gateway, and every console sign-in, carries a bearer token: a signed JWT. The gateway checks
the token itself (signature, issuer, audience, expiry) and reads who is calling from its claims. It keeps no list of
agents, users or groups of its own.

Tokens can come from two places:

| | Built-in key set | Your identity provider (IdP) |
|---|---|---|
| Who signs tokens | The gateway, with a key pair beside `values.yaml` | Asgardeo, Keycloak, Entra ID, Okta, Auth0 or any OpenID Connect provider |
| How you issue them | `cx token`, or the console's Connect page | The console's Connect page (the gateway registers the agent at the IdP and gets its token), or the IdP itself |
| Revoke | Settings, Tokens in the console | Settings, Tokens in the console (deletes the agent's client at the IdP), or in the IdP |
| Use it for | Development, demos, small installs | Production |

> **Both at once.** The gateway always trusts its default issuer (`identity`), and also your IdP when
> `identity.provider` names it. Each token is checked against the issuer it names, with that issuer's keys, so one
> issuer's token can never pass as the other's. With the IdP's admin client set, the console issues new agent tokens
> through the IdP; tokens from the default issuer (`cx token`, earlier agents, your admin token) keep working.
> Identity is set in `values.yaml` only: the console shows it but never changes it.

## 1. The claims the gateway reads

| Claim | Required | Becomes |
|---|---|---|
| `iss` | yes | Must equal `identity.issuer` exactly |
| `aud` | yes | Must contain `identity.audience` |
| `exp` | yes | Expired tokens are refused |
| `sub` | yes | The caller: grant it as `agent:<sub>` |
| `groups`, `roles` | no | Each entry is a `group:<name>` grant; `role:<name>` entries are roles |
| `act.sub` or `on_behalf_of` | no | The user an agent acts for: grant it as `user:<name>` |
| `scope` or `scp` | no | `cx:search`, `cx:read`, `cx:write`, `cx:admin` narrow what the token may do |

Signatures must be `RS256`, `RS384`, `RS512`, `ES256`, `ES384` or `PS256`. Unsigned and HMAC (`HS256`) tokens are
refused, so the IdP must sign access tokens with an asymmetric key, which is the default for all the providers above.

## 2. Built-in key set (no IdP)

This is the default in `values.yaml`:

```yaml
identity:
  issuer: https://dev.local
  audience: cx
  jwks: .contextgw/jwks.json   # created on first use, next to private.pem
admin: [group:admins]
```

Issue tokens from the command line:

```bash
.venv/bin/cx token console-admin --group admins --ttl 28800     # sign in to the console
.venv/bin/cx token dev-assistant --group engineering            # an agent
.venv/bin/cx token dev-assistant --act alice                    # an agent acting for alice
.venv/bin/cx token search-bot --group engineering --scope cx:search
```

Or in the console: **Connect** issues an agent token (shown once), and **Settings, Tokens** lists, renews and
revokes them. Anyone who can read `private.pem` can mint any token, admin included, so keep it out of images and
repositories.

## 3. Connect an OpenID Connect provider

### Configure the gateway

Keep the default issuer, and add your IdP under `provider`:

```yaml
identity:
  issuer: https://dev.local                     # the default issuer: the gateway's own key set, always trusted
  audience: cx
  jwks: .contextgw/jwks.json
  resource: https://cx.example.com              # this gateway's public URL, when behind a proxy
  provider:
    issuer: https://idp.example.com/realms/acme # exactly the iss the IdP puts in its tokens
    jwks: auto                                  # discover the IdP's key set from its issuer
    # audience: cx                              # the aud its tokens carry; the default is identity.audience
admin: [group:admins]                          # who may use the console and the admin API, from either issuer
```

`jwks: auto` reads `<issuer>/.well-known/openid-configuration` (then RFC 8414 metadata) and uses its `jwks_uri`. Give
the JWKS URL instead when the IdP does not publish discovery metadata. Keys are cached for five minutes and fetched
again when a token names an unknown `kid`, so key rotation needs nothing from you.

To trust only the IdP, set `identity.issuer`, `audience` and `jwks` to the IdP's own and leave `provider` out.
Either way, change `values.yaml` and restart: the console shows identity but never changes it.

### Make the IdP issue suitable tokens

In any provider:

1. **An API (resource) for the gateway** whose identifier is the `audience`, here `cx`, so its tokens carry
   `aud: cx`. Without one, most providers set `aud` to the client id, which differs for every agent.
2. **One client per agent**, using the client credentials grant, allowed to request tokens for that API. Its `sub`
   is usually the client id: that is the name you grant in spaces (`agent:<client id>`).
3. **Groups in the token**, if you grant by group: add a `groups` (or `roles`) claim to the access token, as a list
   of strings.
4. **JWT access tokens** signed with RS256 or ES256, not opaque reference tokens.

### Let the console issue agent tokens through the IdP

Give the gateway one admin client of its own, and the console's **Connect, Issue token** works with your IdP:

1. It registers an OAuth client for the agent at the IdP, named `contextgw-<agent>`, with OpenID Connect Dynamic
   Client Registration (RFC 7591), using the admin client.
2. It gets the agent's first token from the IdP with the client credentials grant.
3. It shows the token, and the agent's client id and secret, once. The agent keeps those and gets new tokens from
   the IdP itself. The gateway never stores the agent's secret.
4. It records which client is which agent, with the groups and scopes you chose, so a token from that client is
   that agent: you grant it as `agent:<name>`, the audit log names it, and its groups and scope limit apply even
   though the IdP's token carries neither.
5. **Settings, Tokens** lists these agents. Revoke deletes the client at the IdP, and the gateway refuses its tokens
   from the next request on.

```yaml
identity:
  issuer: https://dev.local
  audience: cx
  jwks: .contextgw/jwks.json
  provider:
    issuer: https://idp.example.com/realms/acme
    jwks: auto
    client_id: env:IDP_CLIENT_ID               # the admin client: it may register and delete clients
    client_secret: env:IDP_CLIENT_SECRET       # always an env: reference, never the value
    scope: <the scopes that allow registration, if the IdP needs them>
    # token_url and registration_url come from the issuer's discovery metadata; set them if it does not list them
```

Set `IDP_CLIENT_ID` and `IDP_CLIENT_SECRET` in the gateway's environment. Many providers set a client credentials
token's `aud` to the client id, not `cx`; the gateway accepts that for clients it registered itself, so no API
authorization is needed per agent. An agent token cannot act for a user (step 5); issue those from the IdP.

## 4. Asgardeo, step by step

Replace `<org>` with your organization's name. The exact endpoints are on each application's **Info** tab.

| Setting | Value |
|---|---|
| Issuer | `https://api.asgardeo.io/t/<org>/oauth2/token` |
| JWKS | `https://api.asgardeo.io/t/<org>/oauth2/jwks` |
| Token endpoint | `https://api.asgardeo.io/t/<org>/oauth2/token` |

1. **Register the gateway as an API resource.** Console, **API Resources**, **New API Resource**: identifier `cx`
   (it becomes the token's audience), display name *Context Gateway*. Add the scopes you want to hand out, such as
   `cx:search`, `cx:read`, `cx:write`.
2. **Create one admin application for the gateway.** **Applications**, **New Application**, **M2M Application**,
   named *Context Gateway*. Under **API Authorization**, authorize it for the management API that allows Dynamic
   Client Registration, with the scopes it lists for creating, viewing and deleting clients. Copy its client id and
   secret into the gateway's environment as `IDP_CLIENT_ID` and `IDP_CLIENT_SECRET`.
3. **Use JWT access tokens.** Under the application's **Protocol** tab, set the access token type to **JWT**.
4. **For people (console admins),** create a standard web or single-page application, authorize it for the same
   API resource, and under **User Attributes** request **groups**, so admins' tokens carry `groups`. Put admins in
   an Asgardeo group named `admins`, which the gateway grants as `group:admins`.
5. **Connect Asgardeo beside the default issuer:**

   ```yaml
   identity:
     issuer: https://dev.local
     audience: cx
     jwks: .contextgw/jwks.json
     provider:
       issuer: https://api.asgardeo.io/t/<org>/oauth2/token
       jwks: https://api.asgardeo.io/t/<org>/oauth2/jwks
       client_id: env:IDP_CLIENT_ID
       client_secret: env:IDP_CLIENT_SECRET
       scope: <the registration API's scopes, as Asgardeo lists them in step 2>
       registration_url: https://api.asgardeo.io/t/<org>/api/identity/oauth2/dcr/v1.1/register
   admin: [group:admins]
   ```

6. **Issue an agent token** in the console: **Connect**, enter the agent's name and groups, **Issue token**. The
   agent appears in Asgardeo as the application `contextgw-<agent>`, and you grant it in spaces as `agent:<name>`.
   To get a new token later, the agent uses the client id and secret it was given:

   ```bash
   curl -s https://api.asgardeo.io/t/<org>/oauth2/token -u "$CLIENT_ID:$CLIENT_SECRET" -d grant_type=client_credentials
   ```

   Without `provider`, create an M2M application per agent by hand, authorize it for the *Context Gateway* API
   resource, and grant it as `agent:<its sub>`; decode a token (step 7) to see that `sub`.

   Check the scope names and the registration URL against your Asgardeo organization: they are on the management
   API's page in the Asgardeo console. To try them before the gateway does, get the admin client's token with those
   scopes, then `POST` a test client to the registration URL with it: `201` means they are right.

### Keycloak, Entra ID, Okta, Auth0

| Provider | Issuer | Audience comes from |
|---|---|---|
| Keycloak | `https://<host>/realms/<realm>` | An audience mapper on a client scope that adds `cx` |
| Microsoft Entra ID | `https://login.microsoftonline.com/<tenant>/v2.0` | The app registration's Application ID URI; use it as `audience` |
| Okta | `https://<org>.okta.com/oauth2/<server>` | The authorization server's Audience |
| Auth0 | `https://<tenant>.auth0.com/` (with the slash) | The API's Identifier |

Each issues agent tokens with the client credentials grant, and all publish discovery metadata, so `jwks: auto`
works.

## 5. Agents acting for a user

To let an agent read only what a user may read, the token must name the user, in `act.sub` (RFC 8693 token
exchange) or in an `on_behalf_of` claim:

```json
{"iss": "https://idp.example.com/realms/acme", "aud": "cx", "sub": "dev-assistant",
 "act": {"sub": "alice"}, "groups": ["engineering"], "exp": 1796428800}
```

Use your IdP's token exchange when it supports it. Otherwise add `on_behalf_of` with a claim mapper or an
Actions/hook script on the client credentials flow. With the built-in key set, `cx token <agent> --act <user>` does
this for you.

## 6. Sign in to the console with the IdP

The console accepts any token that carries an `admin` grant. Get one for an admin from the IdP (for example by
signing in to the web application from step 4 and copying its access token, or with the device or password grant
your IdP allows for admins) and paste it on the sign-in page. Its lifetime is the IdP's access token lifetime.

## 7. Check a token

```bash
TOKEN=...   # from the IdP or cx token
# Its claims (no signature check): iss, aud, sub, groups must match the table in step 1
cut -d. -f2 <<<"$TOKEN" | tr '_-' '/+' | base64 -d 2>/dev/null; echo
# The gateway's verdict
curl -s localhost:8080/cx/v1/capabilities -H "Authorization: Bearer $TOKEN"
```

A refused token gets `401`, and the answer's `detail` says why (`invalid token: ...`). The console's Overview also shows the
**Identity** key set's state and latency among the dependencies.

| Problem | Fix |
|---|---|
| `Invalid issuer` | `identity.issuer` must equal the token's `iss` character for character, trailing slash included |
| `Invalid audience` | Add an API/resource with identifier `cx` in the IdP, or set `identity.audience` to the `aud` it sends |
| `Unable to find a signing key` | The key set URL is wrong or unreachable from the gateway; check the Identity dependency on Overview |
| `The specified alg value is not allowed` | The IdP signs with HS256; switch the client or API to RS256 |
| Console says admin access required | The token has no `groups` entry that `admin:` lists; add the groups claim and the user to the group |
| `malformed groups claim` | `groups` must be a list of strings, not one comma-separated string |

See also the [identity provider](docs/website/docs/administrator/identity-provider.md) and
[tokens](docs/website/docs/administrator/tokens.md) reference pages.
