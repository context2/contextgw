---
title: Organizations
---

# Organizations

An organization keeps one customer's or team's spaces, tokens, agents, memories and audit records apart from everyone else's on the same gateway. A plain install has one, `root`, and behaves exactly as before.

## Who reaches what

- A token belongs to one organization, named by its `org` claim. Without the claim it belongs to `default_org`.
- A caller reaches its own organization. An **admin** of an organization also reaches every organization inside it. Nothing reaches a parent or a sibling.
- Space and document grants, OPA and token scopes work as before, inside what the caller reaches. Organizations only narrow access; nothing widens it.
- An organization the gateway does not have, or whose parent chain is broken or loops, reaches nothing.
- On a plain install an admin token with no organization still reaches every organization. Once a [control plane](control-plane.md) is connected it reaches only `root`, so a missing claim never widens access.
- A space, a document, a memory, an audit record, a token and an agent in another organization are invisible: they are not found, not listed and not counted.

## What belongs to the whole gateway

Settings and records that span every organization are not an organization admin's: modules, models, runtime, guardrails, users, traces, quality, events and the intelligence settings and decision records. Only a caller with no organization, or in `root`, has them.

## Configure

```yaml
orgs:
  acme:
    name: Acme
  acme-eu:
    name: Acme EU
    parent: acme
spaces:
  acme-wiki:
    name: Acme wiki
    org: acme
    read: ["*"]
```

An organization has an id (lower case letters, digits and hyphens), a name, a description, an optional `parent`, a `logo_url` and a `status` (`active` or `suspended`). A suspended organization refuses every call with `org_suspended` and keeps its data.

Organizations made in the console are kept with the console's other settings. The ones declared in `values.yaml`, and the ones a control plane made, show in the console but cannot be changed there. An organization with spaces or with organizations inside it cannot be deleted, and neither can `root` or the default organization.

## Switching and the default

An admin with no organization of their own sees an Organization selector next to the product name, listing the top-level organizations, with the current one shown. Picking one scopes the console to it (the `X-CX-Org` header); the gateway ignores the header for anyone else and once a control plane is connected. **Make default** in the selector, or on the Organizations page, sets `default_org`: where a token with no `org` claim, and a new space, belong. It is kept across restarts and must be an active top-level organization.

## Tokens

```bash
.venv/bin/cx token acme-bot --group acme
```

In the console, a token is issued in the caller's own organization. An admin may name another organization they reach with `org`. Listing, renewing and revoking tokens, and the Agents page, show only the organizations the caller reaches.

## Audit

Each record names its organization once there is more than one. An admin reads their organization's records, and those of the organizations inside it, and no others.

## Limits

An agent's rate and daily token limits are set by agent name, so two organizations that use the same agent name share those counters. Use the plan limits of a control plane to limit an organization as a whole.
