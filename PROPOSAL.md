# Proposal: role-based access control for people

Status: in progress. Built so far (0.7.0): the four roles and their permissions (`modules/guardrails/roles.py`), every
admin endpoint guarded by a named permission, the console showing pages by permission, and people granted a space by
name on the space's People tab. Roles come only from the identity provider; the gateway shows them and cannot set
them. Not built yet: teams, access requests, manager delegation, organization membership and invitations, and
per-organization sign-in.

## Why

Context Gateway had two kinds of person: `admin` and `user`. That was enough while the gateway was one team's tool. It
does not hold up for a SaaS product, for two reasons.

1. **A new person gets an empty console.** A person who signs in without an `admin` role is a `user` with the scopes
   `cx:search`, `cx:read` and `cx:write` (`USER_SCOPES` in `modules/extensions/sso.py`). What they may read comes only
   from their groups, and their groups come only from the roles the identity provider puts in the ID token. A person
   with no matching role sees no spaces and no memories, and the console does not say why or whom to ask. In
   `approval` mode they wait on a pending screen with no way to reach an admin.
2. **Admin was all or nothing.** `is_admin` (`modules/guardrails/identity.py`) was one yes or no, checked at about 80
   places. Whoever could add a user could also edit guardrails, install modules, read the audit log and delete
   organizations. A developer who only needs to connect an agent had to be given all of it, and a SaaS customer could
   not give their own staff less than everything.

## Goals

- A small, fixed set of roles that match how teams work: owner, admin, developer and member.
- Roles are per organization, so one person can be an admin in one organization and a member in another.
- Every console page and admin endpoint is guarded by a named permission, not by `is_admin`.
- A new person lands on a useful screen on the first sign-in, even before anyone grants them a space.
- The identity provider owns who has which role. The gateway reads roles from the provider at each sign-in and never
  sets them itself.
- An admin, or a space's own manager, can give a named person or team access to a space from the console, without
  typing grant strings or touching the identity provider.
- Organizations have members. Who belongs to which organization, with which role, is stored and managed by the gateway,
  and an organization can be created, handed over, suspended and removed without editing files.
- Room to grow into custom roles without another rewrite.

## Non-goals

- Custom, admin-defined roles in the first release. The model allows them; the console for them comes later.
- Setting a person's role from the gateway. Roles are changed at the identity provider only.
- Replacing grants. Space access (`group:`, `user:`, `agent:`, `*`) stays the only thing that decides which documents a
  person or agent may read. The space roles and teams below are a way to *write* those grants from the console; they
  compile down to the same grants. Organization roles (owner, admin, developer and so on) decide what a person may
  *manage*, never what they may *read*.
- Changing how agents authenticate. Agent tokens and their scopes (`cx:search`, `cx:read`, `cx:write`, `cx:spaces`,
  `cx:*`) are unchanged.
- Billing and plan limits. They need the roles but are a separate proposal.

## Anti-goals

- A role that quietly widens what someone can read. Giving a person the `developer` role must never open a space to
  them.
- A second source of truth that drifts from the identity provider. A person removed at the provider must lose their role
  at the next sign-in.

## Proposed roles

Roles belong to an organization. Permissions are the unit; a role is a named bundle of them.

| Role | Who it is for | Can do | Cannot do |
|---|---|---|---|
| `owner` | The person who set the organization up | Everything an admin can, plus SSO settings, billing, deleting the organization | Nothing is withheld inside the organization |
| `admin` | Day-to-day administrators | Users (approve, disable, sign out), spaces, guardrails, models, modules, limits, audit | Change SSO, billing or delete the organization |
| `developer` | People who build agents and connect sources | Create and connect spaces, issue tokens for agents within their own access, Playground | Manage users, guardrails, models, modules, organization settings |
| `member` | Everyone else (the default) | Search and ask, their own memories, their own tokens, spaces they are granted | See or change anything about other people |

### Permissions

Permissions are `resource:action` strings, for example `spaces:create`, `tokens:issue`, `users:manage`,
`guardrails:edit`, `audit:read`, `models:edit`, `modules:manage`, `orgs:manage`, `orgs:delete`. The console hides a
page or button the person lacks the permission for, and the API refuses with `403` and the name of the missing
permission. The API is the real check; the console only reflects it.

## What changes

### 1. Role model

- A person has a role, taken from the identity provider at each sign-in.
- `has(principal, permission)` sits next to `is_admin`, and every admin operation names the permission it needs.
- Session tokens carry the role, and a change at the provider applies at the person's next sign-in. An admin can sign
  a person out on the Users page to apply it at once.

### 2. Getting roles from the identity provider

A provider role named `owner`, `admin` or `developer` gives that gateway role (the highest one if there are several).
Every other role, and a person with no roles, is a `member`. Nothing is configured in `values.yaml` for this. For
organizations, the same mapping applies per organization once membership exists.

### 3. A useful first sign-in

- A `member` with no spaces sees a page that says so, names the organization's admins, and offers a request-access
  action that shows up in the admins' Users page.
- Admins can set **default groups** for new people (for example `group:everyone`), and a space can be marked open to the
  whole organization with the existing `*` grant, so a new person reads something on day one.
- In `approval` mode the pending screen tells the person who was notified and shows their email, instead of a bare
  message.

### 4. Console

Each page in `console/src/App.tsx` names the permission it needs. A person sees a section only when they can open at
least one page in it. The Users page shows a person's role and what it allows, and offers approve, disable and sign out.

### 5. API and audit

- Every admin endpoint declares its permission once, so a review can read the whole policy in one place.
- The audit log records the role and permission used for each admin action.

## Giving people access to spaces

### Today

A space has two lists of grant strings, `read` and `write` (`Space` in `src/core/config.py`). An admin types them on the
space form (`group:engineering`, `user:<sub>`, `*`). The gateway has no list of its own people to pick from on that form,
and a person's groups exist only if the identity provider sends them. So in practice an admin could not give a named
person access to a space unless they knew that person's `sub`, and could not give a team access unless the customer's
identity provider already had a matching role. In a SaaS product the customer's administrator often cannot change their
provider, so this is the reason a new person sees nothing.

### Proposed

1. **Space roles.** Each space has `reader`, `editor` and `manager`.
   - `reader`: search and read the space. Compiles to a `read` grant.
   - `editor`: also ingest and delete documents. Compiles to `read` and `write` grants.
   - `manager`: also change the space's people, sources, guardrails and settings, for that space only.
2. **People picker.** The space page gets a People section. An admin or a manager searches people the gateway already
   knows (everyone who has signed in or was invited), picks a role, and the gateway stores the grants. The person is
   shown by name and email, never by `sub`.
3. **Teams.** A team is a named list of people the gateway keeps (`team:<name>`), usable anywhere a `group:` grant is.
   Teams can also mirror a provider role, so a customer with a good identity provider keeps using it and a customer
   without one is not blocked.
4. **Manager delegation.** A space `manager` who is a plain `member` of the organization can run their own space. They
   cannot create spaces, see other spaces or change organization settings. This is what lets a department lead
   onboard their own people without an admin.
5. **Access requests.** The empty state for a new person lists the organization's spaces that are marked
   discoverable, with a Request access button. The request goes to the space's managers (and to admins if there is
   none), and approving it adds the person as `reader`. Declined and expired requests are kept in the audit log.
6. **Organization-wide spaces.** A space can be marked open to every member of its organization. This uses the `*` grant
   narrowed to the organization, so an open space of one customer is never open to another.
7. **A who-can-see-what view.** The Access page, which today explains one document for one agent, also answers "what
   can this person read" and "who can read this space", with the role or team that gave each result.

Rules that hold throughout: a grant is added or removed only by an admin, an owner or that space's manager; the person
who gives access cannot give more than they have; every change to a space's people is audited with who made it; and
removing a person from an organization removes their access to every space in it.

## Organizations and membership

### Today

An organization is an id and a name (`Org` in `src/core/config.py`) that owns spaces and tokens. It has no members and no
owner. A person or token belongs to one only through an `org` claim, a person with no claim lands in the default
organization, and only admins can create, rename, delete or switch organizations (`modules/extensions/console_orgs.py`).
There is no way to say "Alice is in Acme, Bob is in Globex". For one team that is fine. For SaaS it is the tenant
boundary, and it needs to be real.

### Proposed

1. **Membership.** A table of `(organization, person, role, status)`. A person can belong to several organizations with
   a different role in each, and the console shows an organization switcher to everyone who has more than one, not only
   to admins. Spaces, agents, tokens, teams, the audit log and the Users page are all scoped to the active organization.
2. **Joining.** Three ways, set per organization:
   - **Invitation:** an admin enters an email; the person signs in with their provider and is attached on arrival,
     with the role their provider gives them. Invitations expire and can be revoked.
   - **Domain join:** people whose verified email is on the organization's allowed domains join as `member`, or wait for
     approval. Today `allowed_domains` and `mode` are one global setting; they become per-organization settings.
   - **Provider roles:** the provider's roles, per organization.
3. **Organization lifecycle.** Create (the creator becomes `owner`), rename, transfer ownership, suspend (people are
   refused, data is kept), and delete (spaces must be moved or removed first, as today; then members, teams, tokens and
   index data are removed). Suspending and deleting need the `owner` and are confirmed by typing the organization's name.
4. **Leaving and offboarding.** Removing a member ends their sessions, revokes their personal tokens, removes them from
   teams and space people, and lists the agents they owned so an admin can reassign them.
5. **Isolation.** Every query and every cache key is scoped to the organization, and another organization's space or
   person is as good as missing, as spaces are today. A test suite creates two organizations and tries every endpoint
   across the boundary.
6. **Per-organization sign-in (later).** A SaaS customer wants their own identity provider. The SSO settings move from
   `values.yaml` to a per-organization record that the `owner` edits in the console, and the sign-in page picks the
   provider from the person's email domain or from an organization URL. The first release keeps one provider for the
   whole gateway; the data model leaves room for this.
7. **Limits per organization.** The existing rate and quota settings become per-organization defaults, ready for plans.

## Approaches considered

1. **Add roles as more strings next to `admin`.** Cheapest, but every new role means editing every check, and it cannot
   grow into custom roles.
2. **Permissions as the unit, roles as bundles (chosen).** One table maps roles to permissions, checks name a
   permission, and custom roles later are another row in that table. More work up front, the only shape that fits SaaS.
3. **A full policy engine (OPA) for people as well.** The gateway already supports OPA for document access. It is
   powerful but makes the console depend on an outside service for something every install needs, and makes "what can
   this role do" hard to show in a page. Keep OPA for document policy.

## Migration

- Existing organizations get their members from the people who have signed in: everyone in the default organization, as
  today. Existing grant strings on spaces are kept as they are and shown in the People section, with `user:<sub>`
  resolved to names where the person is known and left as plain text where not.
- A person who had role `admin` keeps it only if the provider gives them the role `admin`; a person with role `user` is
  a `member`. Nothing is lost and nobody gains access.
- Tokens issued before the change keep working, except tokens that were admins only through the group `admins`, which
  are issued again with `cx token --role admin`.
- Ship in steps so each one can be released alone: (1) the permission layer; (2) roles and the Users page; (3) the
  first-sign-in experience; (4) space roles, the people picker and teams; (5) organization membership, invitations and
  lifecycle; (6) per-organization sign-in and limits.

## Risks

- Moving 80 checks to permissions is easy to get subtly wrong. Each moved check needs a test for the allowed role and
  one for the refused role, and a test fails if an admin operation has no permission check (`test_guards.py`).
- Roles per organization mean a person's role depends on the active organization, which the console's switcher must
  make visible.
- A role that can mint tokens (`developer`) must never mint a token wider than the person's own access, borrow a name
  that holds access they lack, or act for a user. These are enforced and tested.

## Open questions

1. Is a team gateway-owned only, or can an admin mirror a provider role into one? (The proposal allows both.)
2. Should access requests go to space managers first, or always to organization admins?
3. Can a person be invited to an organization before they have an account at its identity provider?
4. When per-organization sign-in arrives, does one email domain map to exactly one organization?
5. Does deleting an organization delete its audit log, or keep it for a retention period?
6. Should `developer` see every agent in the organization, or only the ones they created?
7. Does a person with roles in two organizations get one session or one per organization?
8. Should `owner` be one person only, or a short list, and how is ownership transferred at the provider?
9. Do we want a `billing` role separate from `owner` before the first paying customer?
