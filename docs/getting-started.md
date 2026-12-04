# Getting started

You need Python 3.11 or newer. The web console also needs Node.js and pnpm, and the gateway stacks need Docker.

**1. Install**

```bash
python3 -m venv .venv
.venv/bin/pip install -e .                  # core only
.venv/bin/pip install -e ".[onnx,documents,tiktoken]"   # recommended: small int8 models, PDF and Word text
.venv/bin/pip install -e ".[all]"           # optional: every extra (Postgres, Qdrant, NATS, Valkey, ...)
```

**2. Index the knowledge and start the server**

```bash
.venv/bin/cx reindex                        # sync the spaces in cx.yaml into the store, then exit
.venv/bin/cx serve                          # REST + MCP on :8080 (HOST and PORT env vars override)
.venv/bin/cx -c path/to/cx.yaml serve       # use another config file
```

With no `cx.yaml` it still starts, with local sign-in, no spaces and the console on.

**3. Get a token and call it**

```bash
TOKEN=$(.venv/bin/cx token dev-assistant --group engineering)    # an agent in group engineering
TOKEN=$(.venv/bin/cx token dev-assistant --act alice)             # an agent acting for user alice
curl -s localhost:8080/cx/v1/health
curl -s localhost:8080/cx/v1/search -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"query": "how do I roll back a deployment?"}'
```

- **REST API docs:** `http://localhost:8080/cx/v1/docs`
- **MCP endpoint:** `http://localhost:8080/mcp`, with the same bearer token

**4. Optional: the web console**

```bash
make console                                              # builds console/dist (pnpm install + pnpm build)
.venv/bin/cx token console-admin --group cx-admins        # sign-in token for the console (or: make token)
```

Set `console.enabled: true` in `cx.yaml`, restart `cx serve`, open `http://localhost:8080/console`, and paste the token.
The group must match a grant in `admin:` in `cx.yaml` (`group:cx-admins` by default). To work on the console with live
reload, run `cd console && pnpm install && pnpm dev`; it serves on :3000 and sends API calls to the local `cx serve`.

**5. Optional: run with Docker or behind an AI gateway**

```bash
docker compose -f deploy/compose.yaml up --build                              # cx with OPA, OpenTelemetry and Jaeger
docker compose -f deploy/gateways/agentgateway/compose.yaml up --build        # behind agentgateway
docker compose -f deploy/gateways/kong/compose.yaml up --build                # behind Kong
```

For WSO2 AI Gateway, see [deploy/gateways/wso2](../deploy/gateways/wso2/README.md).
For Kubernetes, see [deploy/k8s](../deploy/k8s/README.md).

**6. Operate it**

```bash
.venv/bin/cx versions engineering                     # list a space's versions
.venv/bin/cx snapshot engineering --label before-v2   # label a version so it is never pruned
.venv/bin/cx rollback engineering --to v3             # serve an earlier version
.venv/bin/cx resume engineering                       # let syncs update it again
.venv/bin/cx eval --min-recall 0.9 --min-mrr 0.8      # score retrieval on the golden set
.venv/bin/cx conformance http://localhost:8080 --token "$TOKEN"   # check any context provider (needs .[conformance])
.venv/bin/cx --help                                   # every command
```
