# Identity: connect an identity provider and issue tokens

Every call to Context Gateway, and every console sign-in, carries a bearer token: a signed JWT. The gateway checks
the token itself (signature, issuer, audience, expiry) and reads who is calling from its claims. It keeps no list of
agents, users or groups of its own.

Tokens can come from two places:

| | Built-in key set | Your identity provider (IdP) |
|---|---|---|
| Who signs tokens | The gateway, with a key pair beside `values.yaml` | Asgardeo, Keycloak, Entra ID, Okta, Auth0 or any OpenID Connect provider |
| How you issue them | `cx token`, or the console's Connect page | The console's Connect page (the gateway creates the agent as a user at the IdP and gets its token), or the IdP itself |
| Renew and revoke | Settings, Tokens in the console | Settings, Tokens in the console (revoke deletes the agent's user at the IdP), or in the IdP |
| Use it for | Development, demos, small installs | Production |

> **Both at once.** The gateway always trusts its default issuer (`identity`), and also your IdP when
> `identity.provider` names it. Each token is checked against the issuer it names, with that issuer's keys, so one
> issuer's token can never pass as the other's. With the client of an OpenID Connect application at the IdP set, the
> console issues new agent tokens through the IdP; tokens from the default issuer (`cx token`, earlier agents, your
> admin token) keep working.
> Identity is set in `values.yaml` only: the console shows it but never changes it.

## 1. The claims the gateway reads

| Claim | Required | Becomes |
|---|---|---|
| `iss` | yes | Must equal `identity.issuer`, or `identity.provider.issuer`, exactly |
| `aud` | yes | Must contain the audience, or for the IdP the application's `client_id` |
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
   `aud: cx`. Tokens from the gateway's own application (below) may carry its client id instead; the gateway accepts
   that too.
2. **Groups in the token**, if you grant by group: add a `groups` (or `roles`) claim to the access token, as a list
   of strings.
3. **JWT access tokens** signed with RS256 or ES256, not opaque reference tokens.

### Let the console issue agent tokens through the IdP

Create one standard OpenID Connect application at the IdP for the gateway, and give the gateway its client. The
console's **Connect, Issue token** then works with your IdP, and the agent gets one token, `GATEWAY_TOKEN`, just as
it would from the default issuer:

1. It creates the agent as a user at the IdP, with the agent's name as its user name and a random password, through
   the IdP's SCIM 2.0 API (RFC 7644). The application's own token (client credentials grant) authorizes that call.
2. It gets the user's token from the IdP with the password grant, through the same application, then forgets the
   password. Nothing secret about the agent is stored.
3. It shows the token once, as `export GATEWAY_TOKEN=...`. The IdP sets how long it lasts.
4. It records which user is which agent, with the groups and scopes you chose, so a token for that user is that
   agent: you grant it as `agent:<name>`, the audit log names it, and its groups and scope limit apply even though
   the IdP's token carries neither.
5. **Settings, Tokens** lists these agents. **Renew** sets a new random password at the IdP, gets a new token and
   refuses the agent's earlier ones. **Revoke** deletes the user at the IdP, and the gateway refuses its tokens from
   the next request on.

```yaml
identity:
  issuer: https://dev.local
  audience: cx
  jwks: .contextgw/jwks.json
  provider:
    issuer: https://idp.example.com/oauth2/token
    jwks: auto
    client_id: env:IDP_CLIENT_ID               # the application's client
    client_secret: env:IDP_CLIENT_SECRET       # always an env: reference, never the value
    scope: <the scopes that allow creating, changing and deleting users>
    # user_scope: <scopes to ask for in agents' tokens, if the IdP needs any>
    # token_url comes from the issuer's discovery metadata, scim_url from an issuer ending in /oauth2/token
    # (WSO2 Identity Server, Asgardeo); set either when it cannot be found
```

Set `IDP_CLIENT_ID` and `IDP_CLIENT_SECRET` in the gateway's environment. The application needs the **client
credentials** and **password** grants, and authorization for the SCIM 2.0 Users API. An agent token cannot act for
a user (section 5); issue those from the IdP.

## 4. Asgardeo, step by step

Replace `<org>` with your organization's name. The exact endpoints are on the application's **Info** tab.

| Setting | Value |
|---|---|
| Issuer | `https://api.asgardeo.io/t/<org>/oauth2/token` |
| JWKS | `https://api.asgardeo.io/t/<org>/oauth2/jwks` |
| Token endpoint | `https://api.asgardeo.io/t/<org>/oauth2/token` |
| SCIM 2.0 | `https://api.asgardeo.io/t/<org>/scim2` (found from the issuer) |

1. **Register the gateway as an API resource** (optional). Console, **API Resources**, **New API Resource**:
   identifier `cx`, display name *Context Gateway*, with the scopes you want to hand out, such as `cx:search`,
   `cx:read`, `cx:write`. Without it, agents' tokens carry the application's client id as `aud`, which the gateway
   accepts.
2. **Create the gateway's application.** **Applications**, **New Application**, **Standard-Based Application**,
   **OpenID Connect**, named *Context Gateway*. On its **Protocol** tab:
   - **Allowed grant types**: tick **Client Credential** and **Password**.
   - **Access token type**: **JWT**.
3. **Let it manage users.** On the application's **API Authorization** tab, authorize **SCIM2 Users API** with
   `internal_user_mgt_create`, `internal_user_mgt_update`, `internal_user_mgt_delete` and `internal_user_mgt_view`.
   If you registered the API resource in step 1, authorize it here too.
4. **Allow plain user names**, so an agent named `support-bot` can be a user. **Login & Registration**, **Username**,
   turn on **alphanumeric usernames**. Otherwise name agents with an email address.
5. **For people (console admins),** under the application's **User Attributes** request **groups**, so admins'
   tokens carry `groups`. Put admins in an Asgardeo group named `admins`, which the gateway grants as
   `group:admins`. Admins can sign in through this same application (section 6).
6. **Copy the client.** From the **Protocol** tab, put the client id and secret in the gateway's environment as
   `IDP_CLIENT_ID` and `IDP_CLIENT_SECRET`.
7. **Connect Asgardeo beside the default issuer:**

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
       scope: internal_user_mgt_create internal_user_mgt_update internal_user_mgt_delete internal_user_mgt_view
   admin: [group:admins]
   ```

8. **Issue an agent token** in the console: **Connect**, enter the agent's name and groups, **Issue token**. The
   agent appears in Asgardeo under **User Management, Users**, and you grant it in spaces as `agent:<name>`. Copy the
   `GATEWAY_TOKEN` line; when it expires, **Renew** it in **Settings, Tokens**.

   To check the application before the gateway uses it, get its token with the user management scopes, then list
   users with it: `200` means it may manage them.

   ```bash
   curl -s https://api.asgardeo.io/t/<org>/oauth2/token -u "$IDP_CLIENT_ID:$IDP_CLIENT_SECRET" \
     -d grant_type=client_credentials -d scope="internal_user_mgt_view"
   curl -s https://api.asgardeo.io/t/<org>/scim2/Users -H "Authorization: Bearer <that token>"
   ```

### Keycloak, Entra ID, Okta, Auth0

| Provider | Issuer | Audience comes from |
|---|---|---|
| Keycloak | `https://<host>/realms/<realm>` | An audience mapper on a client scope that adds `cx` |
| Microsoft Entra ID | `https://login.microsoftonline.com/<tenant>/v2.0` | The app registration's Application ID URI; use it as `audience` |
| Okta | `https://<org>.okta.com/oauth2/<server>` | The authorization server's Audience |
| Auth0 | `https://<tenant>.auth0.com/` (with the slash) | The API's Identifier |

All publish discovery metadata, so `jwks: auto` works for trusting their tokens. The console provisions agents only
through an IdP with a SCIM 2.0 Users API and the password grant; set `scim_url` for it. Elsewhere, create agents in
the IdP yourself and grant them as `agent:<their sub>`; decode a token (section 7) to see that `sub`.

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
signing in through the gateway's application from section 4 and copying its access token, or with the password grant
it allows) and paste it on the sign-in page. Its lifetime is the IdP's access token lifetime.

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
| `Invalid audience` | Add an API/resource with identifier `cx` in the IdP, or set `identity.provider.audience` to the `aud` it sends |
| `refused to create <agent>` | The application lacks SCIM 2.0 user management scopes, or the IdP wants an email address as the user name |
| `refused the token request: unauthorized_client` | Allow the client credentials and password grants on the application |
| `Unable to find a signing key` | The key set URL is wrong or unreachable from the gateway; check the Identity dependency on Overview |
| `The specified alg value is not allowed` | The IdP signs with HS256; switch the client or API to RS256 |
| Console says admin access required | The token has no `groups` entry that `admin:` lists; add the groups claim and the user to the group |
| `malformed groups claim` | `groups` must be a list of strings, not one comma-separated string |

See also the [identity provider](docs/website/docs/administrator/identity-provider.md) and
[tokens](docs/website/docs/administrator/tokens.md) reference pages.
