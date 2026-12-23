# Single sign-on

People sign in to the Context Gateway console with an OpenID Connect application at your identity provider (Auth0,
Keycloak, Entra ID, Okta, Asgardeo or any compliant provider). The console has no password and no token field. Agents
keep using tokens the gateway issues, so the provider is only for people.

```
person ── console ──► /console/login ──► your provider (its login page)
                                              │
person ◄── session cookie ◄── /console/callback ◄──┘   the gateway checks the ID token, then issues its own session
```

The gateway signs a person in with the authorization code flow and PKCE, checks the provider's ID token (signature,
issuer, audience, expiry, nonce), and issues a session of its own: a revocable token in an `HttpOnly` cookie. The
provider's tokens are not kept, and the API never accepts them. A person is known by the provider and their `sub`,
never by email, and is created the first time they sign in.

## Roles

The provider tells the gateway a person's **roles** in the ID token (or userinfo), in a claim named `roles`, or one ending in `/roles` such as `https://cx.example.com/roles`, which is what Auth0 requires. Two things come from them:

- **What they may read and write.** Each role is a `group:<role>` grant, so a space that lists `group:engineering` is
  readable by anyone with the role `engineering`.
- **Their gateway role.** A provider role named `admin` or `developer` gives that gateway role (the highest one
  if there are several; a role named `owner` counts as `admin`). Every other role, and a person with no roles, is a `member`. There is nothing to configure for
  this: create the role at the provider and assign it. Roles are managed only at the provider; the **Users** page shows
  a person's role but cannot change it, and a change at the provider applies the next time they sign in (sign them out
  on the Users page to apply it at once).

  | Role | May |
  |---|---|
  | `admin` | Manage people, spaces, agents, guardrails, models, modules and read the audit log |
  | `developer` | Everything a member may, plus create spaces and manage the sources, files, people and settings of spaces they may write, manage every agent and what it remembers, and the apps that sign in |
  | `member` | Search and ask, their own memories and tokens, issue tokens for agents within their own access, and manage those agents |

  A role decides what a person may manage, never what they may read: reading is given per space, by name, on the
  space's **People** tab.

## Settings

```yaml
identity:
  sso:
    issuer: https://idp.example.com/realms/acme   # exactly the provider's issuer; discovery finds the endpoints
    client_id: env:SSO_CLIENT_ID
    client_secret: env:SSO_CLIENT_SECRET          # leave out for a public client (PKCE only)
    redirect_uri: https://cx.example.com/console/callback   # register this at the provider; with console.base: / it is /callback
    scopes: [openid, profile, email]              # add your provider's roles scope when it needs one
    session_ttl: 8h
    access:
      allowed_domains: [example.com]              # verified emails only; empty allows any
      require_roles: []                           # sign in only with one of these roles
      mode: auto                                  # auto | approval | deny
    console_link: false                           # see "The first sign-in"
    logout: provider                              # provider | local
    tenants:
      enabled: false                              # true: a person's first sign-in makes their own workspace
      plan: {id: free, limits: {orgs: 3}}         # the new workspace's plan; left out, the built-in starter plan (Basic)
```

| Setting | Meaning |
|---|---|
| `issuer` | The provider's issuer, exactly as its metadata says, including a trailing slash if it has one (Auth0 does) |
| `access.mode` | `auto`: anyone who passes the rules is let in. `approval`: a person who does not have the `admin` role waits for an admin to approve them on the Users page. `deny`: only people already known, or with the `admin` role |
| `access.allowed_domains` | Email domains allowed. The provider must say the email is verified |
| `access.require_roles` | A person with none of these is refused |
| `session_ttl` | How long a session lasts: `8h`, `30m`, `1d`, or a number of hours |
| `logout` | `provider` also signs the person out at the provider when it has an end session endpoint |
| `tenants.enabled` | Off by default. On, everyone who signs in without a gateway role at the provider gets a workspace of their own: a top-level organization `u-` plus 12 hex characters, made at their first sign-in with no approval, the same one every time after. They are its admin, bound to it, so the gateway's own pages (models, modules, users, settings, traces) stay closed to them. Someone invited to an organization joins it with the invite's role instead. People with a gateway role at the provider (operators) get none |
| `tenants.plan` | The plan a new workspace starts on until a control plane sets its own: `id`, `name`, `limits` (including `orgs`, how many organizations the workspace may have, its own included) and `features`. Left out, the built-in starter plan (id `free`, named Basic): 3 organizations, 1 space, 3 tokens, 200 documents, 30 requests a minute, 200 searches and 50000 context tokens a day, no intelligence, memory, the files connector |

Roles are read again at every sign-in, so removing a role at the provider takes effect when the session ends. An admin
can also change a person's role on the **Users** page, which beats the provider's `admin` role until cleared.

## Auth0

1. **Create the application.** Applications, Create Application, **Regular Web Application**. On its Settings tab copy
   the Domain, Client ID and Client Secret.
2. **Register the URLs.**
   - Allowed Callback URLs: `https://cx.example.com/console/callback`
   - Allowed Logout URLs: `https://cx.example.com/console/`
   - If your plan has OpenID Connect Back-Channel Logout, set its URI to `https://cx.example.com/console/backchannel-logout`.
3. **Create the roles** under User Management, Roles: one named `admin`, and one for each team (for example `engineering`), and assign them
   to people.
4. **Put the roles in the ID token.** Auth0 leaves them out and only accepts custom claims named by a URL. Under
   Actions, Library, build a custom action on the Login flow, then drag it into the flow:

   ```js
   exports.onExecutePostLogin = async (event, api) => {
     api.idToken.setCustomClaim("https://cx.example.com/roles", event.authorization?.roles ?? []);
   };
   ```
5. **Tell the gateway.**

   ```yaml
   identity:
     sso:
       issuer: https://YOUR-TENANT.us.auth0.com/     # note the trailing slash
       client_id: env:SSO_CLIENT_ID
       client_secret: env:SSO_CLIENT_SECRET
       redirect_uri: https://cx.example.com/console/callback
       access:
         allowed_domains: [example.com]
   ```

An Auth0 database account is `email_verified: false` until the person verifies it; with `allowed_domains` set they are
refused until then. Social logins are usually verified.

## Other providers

| Provider | `issuer` | Roles |
|---|---|---|
| Keycloak | `https://host/realms/<realm>` | Add a mapper that puts realm roles in the **ID token**, claim name `roles` |
| Entra ID | `https://login.microsoftonline.com/<tenant>/v2.0` | Define **app roles** on the application and assign them; they arrive in the `roles` claim. Groups past the overage limit are not in the token, so use app roles |
| Okta | `https://<org>.okta.com/oauth2/default` | Add a claim named `roles` to the ID token on the authorization server, with the person's groups |
| Asgardeo, WSO2 | `https://api.asgardeo.io/t/<org>/oauth2/token` | Add the roles to the ID token in the application's user attributes |

Any provider that publishes `/.well-known/openid-configuration` and puts the person's roles in the ID token or userinfo
works the same way.

:::note
The sign-in flow is tested against a stand-in provider that behaves like Auth0 (an issuer with a trailing slash and a
URL-named roles claim) and like a plain one. It has not been run against a live Auth0, Keycloak, Entra ID or Okta tenant.
:::

## The first sign-in

`cx link` prints a single-use link that signs one admin in (five minutes, stored as a hash, audited). Run it on
the host: `docker exec contextgw cx link`, or `kubectl exec ... -- cx link`. It works while
`identity.sso` is not set, so a new install can reach the console and then set it up. Once `identity.sso` is set it is
refused unless `console_link: true`, which is for an outage of the provider. Once the role `admin` is assigned to you at the provider, your first sign-in
needs no link at all.

## Several replicas

Set `identity.token_registry: postgres`. People, sessions, authorization codes and the rest then live in PostgreSQL and
are shared. The login state travels in a signed cookie, so the callback can reach any replica.

## When it does not work

| You see | It means |
|---|---|
| "Sign in is unavailable: not set up" | `identity.sso` is missing or has no `issuer` |
| "The identity provider cannot be reached" | The gateway cannot fetch `issuer` + `/.well-known/openid-configuration`, or its `issuer` field differs from the setting (a trailing slash) |
| "You cannot sign in: token" | The ID token failed a check: audience is not the client id, the signature does not match the provider's keys, or the nonce is wrong |
| "You cannot sign in: domain" | The email is outside `allowed_domains`, or the provider says it is not verified |
| "You cannot sign in: group" | The person has none of `access.require_roles`. Check the roles claim name |
| "You cannot sign in: not-allowed" | `mode: deny`, and no role names the person |
| Signed in, but not an admin | The roles claim is empty, or none is named `admin`. Check what the provider puts in the ID token: the claim must be named `roles`, or end in `/roles` |
| Back to the provider in a loop | The redirect URI at the provider differs from `redirect_uri`, or the cookie is blocked |

Every refusal is in the audit log as `sso_denied` with its reason.
