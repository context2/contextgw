---
title: Access policy
---

Access is decided per space, then per document, before anything is ranked. Every policy fails closed.

## Space grants

```yaml
spaces:
  engineering:
    read: [group:engineering, agent:dev-assistant]   # who may enter the space
    write: [group:engineering]                       # who may ingest or delete
```

A grant is `agent:<name>`, `user:<name>`, `group:<name>`, `role:<name>` or `"*"`. See [claim mapping](identity-provider.md#token-requirements). Write access also requires read access.

### Delegation

An agent acting for a user must pass two checks:

| Check | Satisfied by |
|---|---|
| The agent's | `agent:<name>` or `"*"` |
| The user's | `user:<name>`, the token's groups and roles, or `"*"` |

An agent acting alone is matched by its own name, the token's groups and roles, or `"*"`.

## Document access lists

Front-matter `acl.read`, a pushed `acl`, Confluence page restrictions or a connector's `acl` option narrow access inside a space. The store filters on them before scoring.

Unknown and forbidden spaces get the same answer. Unreadable documents are `not_found`. Grant changes in `values.yaml` take effect on restart, console changes at once, and document ACL changes on the next sync.

The console suggests grants already used by spaces and admins, plus agents and users seen calling (`GET /cx/v1/admin/console/grants`). Admins using the console's space and document views see every document.

## Open Policy Agent

```yaml
policy: {type: opa, url: env:OPA_URL}
```

Space grants are checked first. OPA can only narrow them. With no URL (`OPA_URL` unset), grants decide alone. The default when `policy` is omitted is `grants`.

The gateway posts this input:

```json
{"input": {"agent": "dev-assistant", "user": "alice", "groups": ["group:engineering"],
           "space": "engineering", "action": "read"}}
```

`action` is `read` or `write`. `trust` is added for spaces not marked `internal`.

Only a literal `{"result": true}` allows. An error, timeout or any other answer denies.

| Option | Default |
|---|---|
| `ttl` | 30 seconds of decision caching per principal, space and action |
| `timeout` | 2 seconds |
| `threshold` | 3 failures in a row open the circuit, denying at once |
| `cooldown` | 10 seconds |

## The bundled policy

`deploy/opa/contextgw.rego`:

```rego
package contextgw

import rego.v1

default allow := false

allow if not denied

denied if input.agent in object.get(data, ["cx", "blocked_agents"], [])

denied if {
	input.action == "write"
	input.space in object.get(data, ["cx", "read_only_spaces"], [])
}
```

Edit the lists in `deploy/opa/data.json`:

```json
{"contextgw": {"blocked_agents": ["rogue-bot"], "read_only_spaces": ["company"]}}
```

Add your own deny rules in the Rego. The image runs OPA on `127.0.0.1` with these files, or run it by hand:

```bash
opa run --server --addr=127.0.0.1:8181 deploy/opa/contextgw.rego deploy/opa/data.json
export OPA_URL=http://127.0.0.1:8181/v1/data/contextgw/allow
```

Restart OPA after editing the files, unless you run it with a watch option.

In the image the policies are at `/etc/contextgw/opa`. To change them in Compose or on Kubernetes, rebuild the image, or mount your own `contextgw.rego` and `data.json` over `/etc/contextgw/opa` and restart the container. To use an external OPA instead, set `OPA_URL`.

## Your own policy

`policy` accepts any `package.module:Class` with `allows(principal, space_id, action)`. It replaces the grant check, so enforce grants yourself if you need them. See [Plugins](../developers/plugins.md).

Every decision is recorded in the [audit log](observability.md).
