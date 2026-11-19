# Getting a token

Every call to Context Gateway, and every sign-in to the web console, needs a bearer token. For local development,
`cx token` mints one from the gateway's local key set. A deployed gateway takes OAuth 2.0 bearer tokens from your
identity provider instead; `cx token` does not apply there.

Run these from the repository root, after `python3 -m venv .venv && .venv/bin/pip install -e .`.

## Demo: no token needed

With `console.demo: true` in `cx.yaml`, the console opens straight away with no sign-in page. The gateway hands it an
admin token at `/cx/v1/console/demo-token`. Anyone who can reach the gateway is then an admin, so use it only for
demos on a trusted machine. It needs a local key set (`identity.jwks` as a file) and an `admin` grant to mint for.

## Admin token for the web console

```bash
.venv/bin/cx token console-admin --group cx-admins
```

Open `http://localhost:8080/console/` and paste the printed token into the sign-in page.

This works because `cx.yaml` names the admins:

```yaml
admin: [group:cx-admins]  # may call the admin API and use the console
```

Any token carrying a grant on that list is an admin. If you change the list, mint the token with a matching
`--group` instead. `console-admin` is only the token's subject (who it is issued to); any name works.

The console must be built and enabled first:

```bash
make console                # builds console/dist
# then, in cx.yaml:  console.enabled: true
.venv/bin/cx serve          # REST, MCP and the console on :8080
```

## Agent token

```bash
TOKEN=$(.venv/bin/cx token dev-assistant --group engineering)
curl -s localhost:8080/cx/v1/search -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"query": "how do I roll back a deployment?"}'
```

The token sees only the spaces whose `read` grants match its subject (`agent:dev-assistant`) or its groups
(`group:engineering`).

## Agent acting for a user

```bash
TOKEN=$(.venv/bin/cx token dev-assistant --act alice)
```

The agent then sees only what both it and `alice` may read.

## Options

| Option | Meaning |
|---|---|
| `<sub>` | Who the token is issued to, for example `dev-assistant` or `console-admin` (required) |
| `--group <name>` | A group the token belongs to; repeat it for more than one |
| `--act <user>` | The end user the agent acts for |
| `--ttl <seconds>` | How long the token lasts; the default is `3600` (one hour) |

Tokens expire after an hour by default. When the console signs you out or calls start failing as unauthorized, mint
a new one, or pass a longer `--ttl`:

```bash
.venv/bin/cx token console-admin --group cx-admins --ttl 86400   # one day
```
