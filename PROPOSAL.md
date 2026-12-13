# Proposal: role-based access control for people

Status: in progress. Built so far (0.7.0): the four roles and their permissions (`modules/guardrails/roles.py`), every
admin endpoint guarded by a named permission, the console showing pages by permission, and people granted a space by
name on the space's People tab. Roles come only from the identity provider; the gateway shows them and cannot set
them. Organizations were removed in 0.7.1, so everything here is about one gateway. Not built yet: teams, access
requests and manager delegation.

## Why

Context Gateway had two kinds of person: `admin` and `user`. That was enough while the gateway was one team's tool. It
does not hold up for a SaaS product, for two reasons.

1. **A new person gets an empty console.** A person who signs in without an `admin` role is a `user` with the scopes
   `cx:search`, `cx:read` and `cx:write` (`USER_SCOPES` in `modules/extensions/sso.py`). What they may read comes only
   from their groups, and their groups come only from the roles the identity provider puts in the ID token. A person
   with no matching role sees no spaces and no memories, and the console does not say why or whom to ask. In
   `approval` mode they wait on a pending screen with no way to reach an admin.
2. **Admin was all or nothing.** `is_admin` (`modules/guardrails/identity.py`) was one yes or no, checked at about 80
   places. Whoever could add a user could also edit guardrails, install modules, and read the audit log. A developer who only needs to connect an agent had to be given all of it, and a SaaS customer could
   not give their own staff less than everything.

## Goals

- A small, fixed set of roles that match how teams work: admin, developer and member.
- Every console page and admin endpoint is guarded by a named permission, not by `is_admin`.
- A new person lands on a useful screen on the first sign-in, even before anyone grants them a space.
- The identity provider owns who has which role. The gateway reads roles from the provider at each sign-in and never
  sets them itself.
- An admin, or a space's own manager, can give a named person or team access to a space from the console, without
  typing grant strings or touching the identity provider.
- Room to grow into custom roles without another rewrite.

## Non-goals

- Custom, admin-defined roles in the first release. The model allows them; the console for them comes later.
- Setting a person's role from the gateway. Roles are changed at the identity provider only.
- Replacing grants. Space access (`group:`, `user:`, `agent:`, `*`) stays the only thing that decides which documents a
  person or agent may read. The space roles and teams below are a way to *write* those grants from the console; they
  compile down to the same grants. Roles (admin, developer and member) decide what a person may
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

Permissions are the unit; a role is a named bundle of them.

| Role | Who it is for | Can do | Cannot do |
|---|---|---|---|
| `admin` | Day-to-day administrators | Users (approve, disable, sign out), spaces, guardrails, models, modules, limits, audit | Nothing is withheld |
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

A provider role named `admin` or `developer` gives that gateway role (the highest one if there are several; a role named
`owner` counts as `admin`).
Every other role, and a person with no roles, is a `member`. Nothing is configured in `values.yaml` for this.

### 3. A useful first sign-in

- A `member` with no spaces sees a page that says so, names the admins, and offers a request-access
  action that shows up in the admins' Users page.
- Admins can set **default groups** for new people (for example `group:everyone`), and a space can be marked open to the
  whole gateway with the existing `*` grant, so a new person reads something on day one.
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
4. **Manager delegation.** A space `manager` who is a plain `member` can run their own space. They
   cannot create spaces, see other spaces or change gateway settings. This is what lets a department lead
   onboard their own people without an admin.
5. **Access requests.** The empty state for a new person lists the spaces that are marked
   discoverable, with a Request access button. The request goes to the space's managers (and to admins if there is
   none), and approving it adds the person as `reader`. Declined and expired requests are kept in the audit log.
6. **A who-can-see-what view.** The Access page, which today explains one document for one agent, also answers "what
   can this person read" and "who can read this space", with the role or team that gave each result.

Rules that hold throughout: a grant is added or removed only by an admin or that space's manager; the person
who gives access cannot give more than they have; every change to a space's people is audited with who made it; and
disabling a person ends their sessions.

## Approaches considered

1. **Add roles as more strings next to `admin`.** Cheapest, but every new role means editing every check, and it cannot
   grow into custom roles.
2. **Permissions as the unit, roles as bundles (chosen).** One table maps roles to permissions, checks name a
   permission, and custom roles later are another row in that table. More work up front, the only shape that fits SaaS.
3. **A full policy engine (OPA) for people as well.** The gateway already supports OPA for document access. It is
   powerful but makes the console depend on an outside service for something every install needs, and makes "what can
   this role do" hard to show in a page. Keep OPA for document policy.

## Migration

- Existing grant strings on spaces are kept as they are and shown in the People section, with `user:<sub>` resolved to
  names where the person is known and left as plain text where not.
- A person who had role `admin` keeps it only if the provider gives them the role `admin`; a person with role `user` is
  a `member`.
- Tokens issued before the change keep working, except tokens that were admins only through the group `admins`, which
  are issued again with `cx token --role admin`.
- Ship in steps so each one can be released alone: (1) the permission layer; (2) roles and the Users page; (3) the
  first-sign-in experience; (4) space roles, the people picker and teams.

## Risks

- Moving 80 checks to permissions is easy to get subtly wrong. Each moved check needs a test for the allowed role and
  one for the refused role, and a test fails if an admin operation has no permission check (`test_guards.py`).
- A role that can mint tokens (`developer`) must never mint a token wider than the person's own access, borrow a name
  that holds access they lack, or act for a user. These are enforced and tested.

## Open questions

1. Is a team gateway-owned only, or can an admin mirror a provider role into one? (The proposal allows both.)
2. Should access requests go to space managers first, or always to admins?
3. Should `developer` see every agent, or only the ones they created?
