---
title: Organizations
---

An organization keeps a team's spaces, agents and tokens apart from everyone else's on the same gateway. Every
gateway has the `root` organization, and spaces and tokens belong to it unless they name another.

## Who sees what

- A token belongs to one organization, named by its `org` claim. Without the claim it is in `root`. It sees only that
  organization's spaces, in search, graph, tables, fetch and ingest, whatever its groups grant.
- Admins (the grants in `admin:`, by default `group:admins`) have access to every organization. An admin picks one
  with the `X-CX-Org` header, which the console sets from its organization switcher, and sees all of them without it.
- The header is ignored for every other token, so a token cannot leave its organization.
- Space grants and document access lists work as before, inside the organization.

## Default organization

The default organization is where a token without an `org` claim, and a new space, belong. It is `root` at first.
Make another one the default in the console, from the organization switcher or the Organizations page, or set
`default_org` in `values.yaml`. The default organization cannot be deleted.

## Configure

```yaml
default_org: root
orgs:
  acme:
    name: Acme
spaces:
  acme-wiki:
    name: Acme wiki
    org: acme
    read: [group:acme]
```

Organizations made in the console, under Organizations, are kept with the console's other settings. A space without
`org` is in `root`. An organization with spaces cannot be deleted, and `root` cannot be deleted at all.

## Tokens

```bash
.venv/bin/cx token acme-bot --group acme --org acme
```

In the console, tokens and spaces are created in the organization selected in the header. An agent with the
`cx:spaces` permission creates spaces only in its own organization.

## Audit and agents

Each audit record names the organization it was made in. With an organization selected, the audit log, agents and
tokens pages show only that organization. An agent's memories follow the agent, not an organization.
