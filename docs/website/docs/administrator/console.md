---
title: Web console
---

The console is an optional module with an admin web UI at `/console`, built with React and WSO2's Oxygen UI.

## Build and enable

```bash
make console                                  # builds into console/dist (needs Node and pnpm)
```

```yaml
console:
  enabled: true        # serve /console and its admin endpoints
  allow_install: true  # admins install and uninstall modules ; false turns it off
  marketplace: https://modules.example.com   # optional: install versioned modules from this bucket
  path: console/dist
  spaces_file: .cx/spaces.yaml       # console changes, in the data directory; values.yaml is never rewritten
  uploads_dir: .cx/uploads                   # uploaded files, a folder per space
  files_root: .                              # folder sources must be inside this folder
```

## Sign in

People sign in to the console with an OpenID Connect application, not with a token. The console has no sign-in page of its own: an unsigned-in visitor is sent to the provider and returns to the page they asked for. Set the application once in `values.yaml`:

```yaml
identity:
  sso:
    issuer: https://idp.example.com/realms/acme   # discovery finds the endpoints
    client_id: env:SSO_CLIENT_ID
    client_secret: env:SSO_CLIENT_SECRET          # leave out for a public client (PKCE only)
    redirect_uri: https://cx.example.com/console/callback   # register this at the provider
    scopes: [openid, profile, email]              # plus your provider's roles scope when it needs one
    session_ttl: 8h
    claims: {roles: roles}                        # the claim with the person's roles: a name, a URL (Auth0), or a path such as realm_access.roles
    roles:                                        # provider role to gateway role: admin or user
      platform-admins: admin
      engineering: user
    admins: [alice@example.com]                   # admins from their first sign-in, by subject or verified email
    access:
      allowed_domains: [example.com]              # verified emails only; empty allows any
      require_roles: []                           # sign in only with one of these roles
      default_role: user                          # for a person no role mapping names
      mode: auto                                  # auto | approval (new people wait for an admin) | deny (known people only)
    console_link: false                           # see below
```

The gateway signs people in with the authorization code flow and PKCE, checks the provider's ID token (signature, issuer, audience, expiry, nonce), and issues the person a session of its own: a revocable token, `session_ttl` long, in an `HttpOnly` cookie. The provider's tokens are not kept and are never accepted by the API. A person is known by the provider and their `sub`, never by email, and is created the first time they sign in. Their roles are read again at every sign-in, so removing someone at the provider ends their access when their session does. A role `admin` makes the person an admin as the `admin` list in `values.yaml` defines it, and the console is for admins; `user` is a person with search, read and write permissions.

Signing out ends the session and, when the provider has an `end_session_endpoint`, signs the person out there too (`logout: local` keeps the provider session). The sign-in people see on the way back is the provider's. The gateway shows a short page only when a sign-in fails (access denied, waiting for approval), after sign-out, and when the provider is not set up or cannot be reached.

With several replicas, set `identity.token_registry: postgres`: people and sessions are then shared. The login state travels in a signed cookie, so the callback can reach any replica.

### Users

The **Users** page lists everyone who has signed in: gateway role, status, provider roles, last sign-in and live sessions. With `access.mode: approval`, new people wait there until an admin approves them (`POST /cx/v1/admin/console/users/action` with `approve`). An admin can also disable or enable a person, set their role (which beats the provider's mapping until cleared), and sign them out everywhere. Disabling, changing a role and signing out end the person's sessions at once, and nobody can disable or demote themselves.

### People who are not admins

A person whose role is `user` gets a smaller console, not the admin one: **My tokens** (below), **My access** (who they are, their roles, the spaces they may read and write), **My memories** (what agents remember about them, each forgettable, or all at once) and the **Playground** as themselves, to search and to ask the language model. The model is asked as the Models page sets it up, with only what that person may read and remember, and they cannot change how it is asked. The same routes are open to anyone with a session: `GET /cx/v1/me`, `GET /cx/v1/me/playground`, `POST /cx/v1/me/ask`, and the REST `search` and `memories` routes every token already has. Every admin endpoint still answers `403` to them; the console hides pages, the gateway decides.

### Personal tokens

**My tokens** (every signed-in person, admins too) issues tokens that are the person: for a tool such as an MCP client that calls the gateway for them. A personal token has the person's identity and the same groups or fewer, never more, with `cx:search`, `cx:read` and `cx:write` at most, a lifetime of up to 30 days (a week by default), and a limit of 20 live tokens. It is shown once, listed with its last use, and revoked by its owner. Only a console session can create one: a personal token cannot make more. Disabling a person revokes their personal tokens along with their sessions; signing them out everywhere ends sessions only. Admins see these tokens on the Tokens page. API: `GET`/`POST /cx/v1/me/tokens`, `DELETE /cx/v1/me/tokens/{id}`.

### MCP clients and other apps (OAuth)

With the console on, the gateway is an OAuth 2.1 authorization server, and the protected resource metadata (RFC 9728) at `/.well-known/oauth-protected-resource` names it as the authorization server. An MCP client such as Claude Desktop or Cursor needs no token pasted in: it discovers `/.well-known/oauth-authorization-server` (RFC 8414), registers itself (`POST /oauth/register`, RFC 7591: public clients with `https` or loopback redirect URIs), and sends the person to `/cx/v1/oauth/authorize` with PKCE (S256, required). The person signs in with single sign-on if they are not, sees who is asking and for which scopes (`cx:search`, `cx:read`, `cx:write`, never admin) on a consent screen, and allows or denies. The app then exchanges the code at `/oauth/token` for a token that is the person, one hour long, and a refresh token, 30 days long, that is replaced at every use: one used twice ends the whole family. Codes last a minute and work once.

Tokens it issues see only what the person sees, and are revoked at once when the person is disabled. The **Apps** page lists the apps registered here, how many tokens each holds, and removes one, which ends all of its tokens. `POST /oauth/revoke` (RFC 7009) lets an app revoke its own. Registration and token requests are rate limited per address. The session cookie is `SameSite=Lax` so a sign-in that starts at another site (an app's browser window) finds it; state changes still need the console's `X-CX-Console` header.

### The command line (`cx login`)

`cx login --server https://cx.example.com` signs a person in from a terminal with a device code (RFC 8628): it prints a short code and a link, the person opens the link, signs in with single sign-on if needed, checks the code and approves, and the command is signed in. The tokens (an access token and a refresh token, renewed as needed) are kept in `~/.config/contextgw/credentials.json`, readable only by the user. `cx whoami` shows who the gateway says you are, and `cx logout` forgets the sign-in and revokes it. The server comes from `--server`, `$CX_SERVER` or `identity.resource`. The endpoints are `POST /oauth/device_authorization` and the `urn:ietf:params:oauth:grant-type:device_code` grant at `/oauth/token`, with `slow_down`, `authorization_pending` and `expired_token` answers; codes last ten minutes and a poll faster than five seconds is told to slow down.

### The first sign-in, and when the provider is down

`cx console-link` prints a single-use URL that signs one admin in: valid for five minutes, one use, stored only as a hash, and audited. Run it on the host (`docker exec contextgw cx console-link`, `kubectl exec ... -- cx console-link`). It works while `identity.sso` is not set, so a new install can reach the console and then set it up. Once `identity.sso` is set it is refused unless `console_link: true`, which is for an outage of the provider. It is not a bearer token for the API.

```bash
cx serve
cx console-link                              # a link that signs you in once
```

Open the link. `make start` installs the core, builds the console, indexes and serves.

:::warning
Leave `allow_install` off unless you want admins to run `pip` on the host.
:::

The container image includes the console build, so `/console` is served from it.

For development, `cd console && pnpm install && pnpm dev` serves the UI on port 3000 and proxies `/cx` to `cx serve` on 8080.

To show the console with no gateway behind it, run it in demo mode: `cd console && VITE_DEMO=1 pnpm dev`, then open
`http://localhost:3000/console/`. It opens signed in as an admin, on sample spaces, agents, audit events, traces,
guardrails and modules; changes last until the page reloads. Only a build with `VITE_DEMO=1` includes the sample
data.

## Pages

| Page | What it does |
|---|---|
| Overview | Requests, denials and failures over time, recent activity, and the state of each service the gateway relies on |
| Connect | How agents connect (MCP, REST, AI Gateway, A2A), and agent tokens with their permissions |
| Playground | Search, or ask the language model, as yourself or as any agent, with its permissions and guardrails applied |
| Spaces | Documents, data sources, access, snapshot, rollback and resume, sync or re-index. Updates live |
| Tables | CSV tables you may read, queried with SQL or in words |
| Graph | Documents, sections, entities and links as you may see them |
| Quality | Golden-set evaluation (recall, MRR, hit@1, leaks) and the conformance kit |
| Guardrails | Chain order and settings, identity, authorization and limits, and a try-it box |
| Agents | Agents seen calling, daily token use, and their memories by user |
| Audit log | Recent records, filtered by agent or operation |
| Marketplace | Stores, connectors, parsers, guardrails, models and extensions, and installable modules |
| Models | LLM provider, embedder, reranker, tokenizer, enrichment, parsing, rewriter and memory |
| Runtime | Result limits, cache, background sync, keyword language, freshness, memory, versions, golden set |
| Settings | Health, version, addresses, issued tokens and your session |

## Dependencies

The bottom of Overview shows each service the gateway relies on, in one row: PostgreSQL and Qdrant always, and Valkey, NATS, the blob bucket, a remote identity key set, the language model, the marketplace and docling-serve when they are configured. Every 15 seconds the gateway times one light check of each (a `SELECT 1`, a `PING`, a small `GET`, never a write) with a 5-second limit, all at once so one slow service never holds the rest. A service is **slow** when the median of its last three checks is over its usual limit, and **down** when the last check failed; hovering it shows where it is, its p95 and why. `GET /cx/v1/admin/console/dependencies` returns the same, with the last 40 checks of each. Targets are shown as host and port only, never credentials.

## Spaces and documents

See [Knowledge spaces](../userguide/spaces.md#manage-spaces-in-the-console), [uploads](../userguide/connectors.md#uploads) and [documents](../userguide/documents.md#delete-a-document).

## Models

`GET` and `PUT /cx/v1/admin/console/models`. Choices apply at once and are saved, except the embedding model, which applies after a restart (`POST /cx/v1/admin/console/restart`); stored space documents are then re-embedded. A change to indexing re-indexes every space. LLM-backed steps need a provider first.

## Guardrails and security

`PUT /cx/v1/admin/console/guardrails` saves the chain. `PUT /cx/v1/admin/console/guardrails/settings` edits identity (`issuer`, `audience`, `jwks`), admin grants (`admin`) and request limits (`rate_per_minute`, `tokens_per_day`, `rate_store`, `webhook_secret`). The space policy engine and its URL are shown, not changed.

- A change that would refuse the admin making it, by token or admin grant, is rejected.
- URLs with passwords, and secrets, are accepted only as `env:NAME` references.
- The console never shows `values.yaml`: it is the starting configuration.

## Runtime

`GET` and `PUT /cx/v1/admin/console/runtime`. Settings are saved to `spaces_file`, apply at once and replace the starting ones at startup.

| Setting | Range |
|---|---|
| `max_top_k`, `default_top_k` | 1 to 500; default not above maximum |
| `cache_ttl` | 0 to 86400 seconds |
| `sync_interval` | 0, or 10 to 604800 seconds |
| `analyzer` | `english`, `simple`, `snowball:<language>`; a change re-indexes |
| `freshness_half_life_days`, `freshness_weight` | 0 or more; weight 0 to 1 |
| `memory_scope`, `memory_ttl_days` | `agent` or `user`; 0 or more |
| `versions_keep` | 0 to 100 |
| `golden` | A golden set file on the host |

Storage, NATS and OpenTelemetry are set in `values.yaml` and the deployment, not here.

## Quality

`POST /cx/v1/admin/console/evaluate` (`k`, `mode`) runs the golden set as each case's own principal, without spending agents' rate limits or quotas (`quality` extra). `POST /cx/v1/admin/console/conformance` runs the conformance kit over HTTP as the signed-in admin (`conformance` extra); with a local key set it mints a token that may read nothing for the isolation checks.

## Live updates and sync

`GET /cx/v1/admin/console/events` is a server-sent event stream: a `changed` event follows every write and finished sync. Syncs run on schedule, on webhooks and on demand (`POST /cx/v1/admin/console/sync`: one space or all, optionally `force`).

## Access

Enter a document ID, an agent, its groups and optionally the user it acts for. The page shows, for each space holding the document, whether that caller can read it and why not.

## Agents

`GET /cx/v1/admin/console/agents` lists agents; `POST /cx/v1/admin/console/memories/forget` takes `memory_id`, or `agent` and optionally `user`.

## Modules

`GET /cx/v1/admin/console/modules` lists every plugin and every marketplace module: the version installed, the newest that fits this gateway, where it is in use, and whether it is blocked. `POST .../modules/install` (`extra`, optional `version`), `POST .../modules/update` and `POST .../modules/uninstall` (`extra`) change them, only when `allow_install` is true and only from the configured marketplace.

In the image, modules installed from the console go to `/data/python` (`PYTHONUSERBASE`, `pip --user`), so they survive restarts and work with a read-only root filesystem. Modules baked in at build time (`--build-arg CONTEXTGW_MODULES=...`) stay in the image and cannot be uninstalled from the console.

Installs check the index signature and expiry, the wheel's sha256 and the dependency lock's hashes. Uninstalling is refused while the module is in use. A result with `restart_required` means a feature module's packages were already loaded; the page then offers a restart. See [Optional modules](../installation/optional-modules.md), and [Modules](../developers/modules.md) to publish your own.

Every console endpoint (`/cx/v1/admin/console/...`) needs an admin grant. Operations are audited like any other. `/console` and `/console/` both open the UI.

## Playground

The Playground runs as you, or as any agent that has a working token (or a grant in a space). Pick **Run as**, and optionally **Acting for user**: the run then sees only what that agent, and that user, may read, with the groups and permissions its newest token carries. A token whose permissions leave out search or augment is refused, as it would be for the agent.

- **Search** takes the same options as the `search` tool: spaces, mode and number of results. The last few queries are kept for the session.
- **Ask the model** chats with the language model provider (`llm.upstream`, set on the Models page). The model gets what `augment` would add for that agent: context from the spaces it may read, and its memories. Which model it uses, and the instructions, temperature, maximum tokens, knowledge, memories and number of sources, are set on the **Models** page (Language model and Playground): pick any model the provider lists or type another. The tab shows that setup in one line, and each answer shows its sources and the exact prompt that was sent. **Copy as cURL** gives the matching `/v1/chat/completions` request.

A run is audited as the admin (`console_playground_search`, `console_playground_ask`) and is never charged to the agent's rate limit or token quota. Admin endpoints: `GET /cx/v1/admin/console/playground` (agents and models), `POST .../playground/search` and `POST .../playground/ask`.
