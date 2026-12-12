# Identity: connect an identity provider and issue tokens

Every call to Context Gateway, and every console sign-in, carries a bearer token: a signed JWT. The gateway checks
the token itself (signature, issuer, audience, expiry) and reads who is calling from its claims. It keeps no list of
agents, users or groups of its own.

Tokens can come from two places:

| | Built-in key set | Your identity provider (IdP) |
|---|---|---|
| Who signs tokens | The gateway, with a key pair beside `values.yaml` | Asgardeo, Keycloak, Entra ID, Okta, Auth0 or any OpenID Connect provider |
| How you issue them | `cx token`, or the console's Connect page | The console's Connect page (the gateway creates the agent at the IdP and gets its token), or the IdP itself |
| Renew and revoke | Settings, Tokens in the console | Settings, Tokens in the console (revoke deletes the agent at the IdP), or in the IdP |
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
| `org` | no | The one organization the token belongs to; `root` when absent. Admins reach every organization |
| `act.sub` or `on_behalf_of` | no | The user an agent acts for: grant it as `user:<name>` |
| `scope` or `scp` | no | `cx:search`, `cx:read`, `cx:write`, `cx:spaces`, `cx:admin`, `cx:*` set what the token may do |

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
.venv/bin/cx token me --group admins --ttl 28800                # sign in to the console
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

On WSO2 Identity Platform and Asgardeo, which give AI agents identities of their own, create one standard OpenID
Connect application for the gateway and give the gateway its client. The console's **Connect, Issue token** then
works with your IdP, and the agent gets one token, `GATEWAY_TOKEN`, just as it would from the default issuer:

1. It creates the agent at the IdP with the Agents API (`POST /scim2/Agents`), named after the agent, owned by the
   user you name in `owner`. The application's own token (client credentials grant) authorizes that call. The IdP
   answers with the agent's ID and its agent secret.
2. It signs the agent in through the application with that agent ID and secret, as the IdP documents for an agent
   acting on its own: app-native authentication (`/oauth2/authorize` with `response_mode=direct`, then
   `/oauth2/authn`), then the authorization code grant with PKCE. It then forgets the secret. Nothing secret about
   the agent is stored.
3. It shows the token once, as `export GATEWAY_TOKEN=...`. The IdP sets how long it lasts.
4. It records which IdP agent is which agent here, with the groups and scopes you chose, so a token for that agent
   is that agent: you grant it as `agent:<name>`, the audit log names it, and its groups and scope limit apply even
   though the IdP's token carries neither.
5. **Settings, Tokens** lists these agents. **Renew** sets a new agent secret at the IdP, gets a new token and
   refuses the agent's earlier ones. **Revoke** deletes the agent at the IdP, and the gateway refuses its tokens
   from the next request on.

```yaml
identity:
  issuer: https://dev.local
  audience: cx
  jwks: .contextgw/jwks.json
  provider:
    issuer: https://api.asgardeo.io/t/<org>/oauth2/token
    jwks: auto
    client_id: env:IDP_CLIENT_ID               # the application's client
    client_secret: env:IDP_CLIENT_SECRET       # always an env: reference, never the value
    redirect_uri: https://cx.example.com/callback   # an authorized redirect URL of the application; never visited
    owner: <user id>@<org>                     # the user who owns the agents the gateway creates
    scope: internal_agent_mgt_create internal_agent_mgt_update internal_agent_mgt_delete internal_agent_mgt_view
    # agent_scope: <scopes to ask for in agents' tokens; the default is openid>
    # name: <what the console calls the provider; Asgardeo and WSO2 Identity Server are known from the issuer>
    # token_url, authorize_url, authn_url and scim_url are found from an issuer ending in /oauth2/token; set them
    # when they cannot be
```

Set `IDP_CLIENT_ID` and `IDP_CLIENT_SECRET` in the gateway's environment. An agent token cannot act for a user
(section 5); issue those from the IdP.

## 4. Asgardeo, step by step

Replace `<org>` with your organization's name. The exact endpoints are on the application's **Info** tab.

| Setting | Value |
|---|---|
| Issuer | `https://api.asgardeo.io/t/<org>/oauth2/token` |
| JWKS | `https://api.asgardeo.io/t/<org>/oauth2/jwks` |
| Token, authorize, authn | `https://api.asgardeo.io/t/<org>/oauth2/token`, `/authorize`, `/authn` (found from the issuer) |
| Agents API | `https://api.asgardeo.io/t/<org>/scim2/Agents` (found from the issuer) |

1. **Register the gateway as an API resource** (optional). Console, **API Resources**, **New API Resource**:
   identifier `cx`, display name *Context Gateway*, with the scopes you want to hand out, such as `cx:search`,
   `cx:read`, `cx:write`. Without it, agents' tokens carry the application's client id as `aud`, which the gateway
   accepts.
2. **Create the gateway's application.** **Applications**, **New Application**, **Standard-Based Application**,
   **OpenID Connect**, named *Context Gateway*, with an authorized redirect URL such as
   `https://cx.example.com/callback` (the gateway never visits it). On its **Protocol** tab:
   - **Allowed grant types**: tick **Code** and **Client Credential**.
   - **Access token type**: **JWT**.
3. **Let agents sign in without a browser.** On the application's **Advanced** tab, turn on **App-Native
   Authentication**. On its **Login Flow** tab, keep **Username & Password** as the first step.
4. **Let it manage agents.** On the application's **API Authorization** tab, authorize the **SCIM2 Agents API**
   with `internal_agent_mgt_create`, `internal_agent_mgt_update`, `internal_agent_mgt_delete` and
   `internal_agent_mgt_view`. If you registered the API resource in step 1, authorize it here too.
5. **Find the owner.** Agents need an owner: open your own user (or an admin's) under **User Management, Users**,
   and copy its user ID. The owner is `<user id>@<org>`.
6. **For people (console admins),** under the application's **User Attributes** request **groups**, so admins'
   tokens carry `groups`. Put admins in an Asgardeo group named `admins`, which the gateway grants as
   `group:admins`. Admins can sign in through this same application (section 6).
7. **Copy the client.** From the **Protocol** tab, put the client id and secret in the gateway's environment as
   `IDP_CLIENT_ID` and `IDP_CLIENT_SECRET`.
8. **Connect Asgardeo beside the default issuer:**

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
       redirect_uri: https://cx.example.com/callback
       owner: <user id>@<org>
       scope: internal_agent_mgt_create internal_agent_mgt_update internal_agent_mgt_delete internal_agent_mgt_view
   admin: [group:admins]
   ```

9. **Issue an agent token** in the console: **Connect**, enter the agent's name and groups, **Issue token**. The
   agent appears in Asgardeo under **Agents**, and you grant it in spaces as `agent:<name>`. Copy the
   `GATEWAY_TOKEN` line; when it expires, **Renew** it in **Settings, Tokens**.

   To check the application before the gateway uses it, get its token with the agent management scopes, then list
   agents with it: `200` means it may manage them.

   ```bash
   curl -s https://api.asgardeo.io/t/<org>/oauth2/token -u "$IDP_CLIENT_ID:$IDP_CLIENT_SECRET" \
     -d grant_type=client_credentials -d scope="internal_agent_mgt_list"
   curl -s https://api.asgardeo.io/t/<org>/scim2/Agents -H "Authorization: Bearer <that token>"
   ```

### Keycloak, Entra ID, Okta, Auth0

| Provider | Issuer | Audience comes from |
|---|---|---|
| Keycloak | `https://<host>/realms/<realm>` | An audience mapper on a client scope that adds `cx` |
| Microsoft Entra ID | `https://login.microsoftonline.com/<tenant>/v2.0` | The app registration's Application ID URI; use it as `audience` |
| Okta | `https://<org>.okta.com/oauth2/<server>` | The authorization server's Audience |
| Auth0 | `https://<tenant>.auth0.com/` (with the slash) | The API's Identifier |

All publish discovery metadata, so `jwks: auto` works for trusting their tokens. They have no Agents API, so the
console does not create agents in them: create a client per agent there yourself (client credentials grant), and
grant it as `agent:<its sub>`; decode a token (section 7) to see that `sub`.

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
signing in through the gateway's application from section 4 and copying its access token) and paste it on the sign-in page. Its lifetime is the IdP's access token lifetime.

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
| `refused to create <agent>` | Authorize the SCIM2 Agents API with the `internal_agent_mgt_*` scopes, and set `owner` |
| `offers no agent ID and secret sign-in` | Turn on App-Native Authentication, with Username & Password in the login flow |
| `refused the token request: unauthorized_client` | Allow the Code and Client Credential grants on the application |
| `Unable to find a signing key` | The key set URL is wrong or unreachable from the gateway; check the Identity dependency on Overview |
| `The specified alg value is not allowed` | The IdP signs with HS256; switch the client or API to RS256 |
| Console says admin access required | The token has no `groups` entry that `admin:` lists; add the groups claim and the user to the group |
| `malformed groups claim` | `groups` must be a list of strings, not one comma-separated string |

See also the [identity provider](docs/website/docs/administrator/identity-provider.md) and
[tokens](docs/website/docs/administrator/tokens.md) reference pages.
