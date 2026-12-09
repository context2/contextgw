---
title: Delegated access
---

When an agent acts for a user, it sees only what **both** may read. This tutorial shows that with the sample knowledge.

## Before you begin

Complete the [Quickstart](../get-started/quickstart.md), with the repository's unchanged `values.yaml`, and keep `cx serve` running.

The relevant access rules are:

| Item | Read grants |
|---|---|
| Space `engineering` | `group:engineering`, `agent:dev-assistant` |
| Space `company` | `*` |
| Space `finance` | `group:finance` |
| Document `security-incident-review` in `engineering` | `group:security` (front-matter `acl.read`) |

## How a token is checked

| Token claim | Grant it satisfies |
|---|---|
| `sub` | `agent:<name>` |
| `act.sub` (RFC 8693) or `on_behalf_of` | `user:<name>` |
| `groups`, and plain entries of `roles` | `group:<name>` |
| `roles` entries written `role:<name>` | `role:<name>` |

With a user in the token, two checks must both pass:

- **Agent check:** `agent:<name>` or `*`.
- **User check:** `user:<name>`, the token's groups and roles, or `*`.

The token's groups and roles then belong to the user, not to the agent. Both the space and the document ACL must pass.

## 1. Define a helper

```bash
spaces() {
  curl -s localhost:8080/cx/v1/spaces -H "Authorization: Bearer $1" \
    | python3 -c 'import json,sys; print([s["space_id"] for s in json.load(sys.stdin)["spaces"]])'
}
```

## 2. Compare tokens

An agent on its own:

```bash
spaces "$(.venv/bin/cx token dev-assistant)"
# ['engineering', 'company']
```

The same agent for `alice`, who has no groups:

```bash
spaces "$(.venv/bin/cx token dev-assistant --act alice)"
# ['company']
```

For `alice` in group `engineering`:

```bash
spaces "$(.venv/bin/cx token dev-assistant --act alice --group engineering)"
# ['engineering', 'company']
```

An agent that was not granted, for the same `alice`:

```bash
spaces "$(.venv/bin/cx token other-bot --act alice --group engineering)"
# ['company']
```

## 3. Check a restricted document

An agent acting alone with group `security` can read the incident review:

```bash
SEC=$(.venv/bin/cx token sec-assistant --group engineering --group security)
curl -s localhost:8080/cx/v1/documents/security-incident-review -H "Authorization: Bearer $SEC"
```

`dev-assistant` acting for `alice` cannot, even though `alice` is in `security`:

```bash
ALICE=$(.venv/bin/cx token dev-assistant --act alice --group engineering --group security)
curl -si localhost:8080/cx/v1/documents/security-incident-review -H "Authorization: Bearer $ALICE"
```

The result is HTTP 404 with code `not_found`. The document's only grant is `group:security`, which the user matches and the agent does not.

## 4. Grant the agent

Edit the front matter of `examples/knowledge/engineering/security-incident-review.md`:

```yaml
acl:
  read: [group:security, agent:dev-assistant]
```

Restart `cx serve` so it syncs the change, then repeat the last request. It now returns the document. A user outside `security` still cannot read it through this agent:

```bash
BOB=$(.venv/bin/cx token dev-assistant --act bob --group engineering)
curl -si localhost:8080/cx/v1/documents/security-incident-review -H "Authorization: Bearer $BOB"
```

:::caution
`agent:dev-assistant` also lets that agent read the document when it acts on its own, with no user in the token.
:::

Undo the edit when you finish.

## 5. See what denial looks like

Asking for a space you may not read gives HTTP 403:

```bash
curl -si localhost:8080/cx/v1/search \
  -H "Authorization: Bearer $ALICE" -H 'content-type: application/json' \
  -d '{"query": "budget", "spaces": ["finance"]}'
```

The code is `forbidden`. An unknown space gets the same answer, so existence is not revealed. A search with no `spaces` list covers only readable spaces.

## 6. Read the audit log

```bash
ADMIN=$(.venv/bin/cx token console-admin --group admins)
curl -s "localhost:8080/cx/v1/admin/audit?user=alice&limit=5" -H "Authorization: Bearer $ADMIN"
```

Each record names the agent, user, operation, spaces, document IDs and policy decisions. It holds no content or queries.

## In production

Your identity provider issues the delegated token, typically through RFC 8693 token exchange, with the user in `act.sub`. `cx` validates the signature, issuer, audience and expiry itself, even behind a gateway. Identity comes only from the signed token, never from request headers. See [Identity provider](../administrator/identity-provider.md) and [Policy](../administrator/policy.md).
