---
title: AI gateways
---

Context Gateway works on its own or behind any AI or API gateway. The gateway decides whether an agent may reach it. Context Gateway validates the token again and decides what the agent may read. So every setup must **forward the caller's token**.

## Choose a binding

| Gateway feature | Point it at |
|---|---|
| MCP proxy or MCP target | `/mcp` |
| REST API import | `/cx/v1/openapi.json` |
| LLM route | `/v1/chat/completions` ([passthrough](augment.md#chat-passthrough), needs `llm.upstream`) |
| Request callout | `POST /cx/v1/augment` |
| Agent delegation | `/a2a` and `/.well-known/agent-card.json` |

Behind a proxy, set the public URL so auth discovery is right:

```yaml
identity:
  resource: https://cx.example.com
```

## Bundled stacks

Run these from the repository root. Each extends the `provider` service of `deploy/compose.yaml` (the image, with Valkey, NATS and OPA inside) and runs `postgres` and `qdrant` beside it. Create the local key set first, for example with `cx token dev-assistant`; the stack mounts `.cx/jwks.json` into `/data/jwks.json`.

These gateways verify the token's signature, so mint tokens for them with `cx token <agent> --jwt`. The default `cx_` token is opaque and only the gateway can check it.

### agentgateway

```bash
docker compose -f deploy/gateways/agentgateway/compose.yaml up --build
```

MCP is at `http://localhost:3000/mcp`. `config.yaml` checks the JWT strictly (issuer `contextgw`, audience `cx`, keys from `.cx/jwks.json`) and passes it through.

### Kong

```bash
docker compose -f deploy/gateways/kong/compose.yaml up --build
```

Kong 3.9 runs without a database on `:8000`, with its admin API on `:8001`. `kong.yaml` routes `/cx/v1`, `/mcp`, `/v1/chat/completions`, `/a2a` and the agent card, forwards `Authorization`, and rate-limits to 120 requests a minute. The `/.well-known/context-provider` and `/.well-known/oauth-protected-resource` paths are not routed; add them if clients discover through Kong.

Check either stack end to end (search works, a missing token gets `401`):

```bash
make smoke GATEWAY=kong          # or agentgateway
```

### WSO2 AI Gateway

The WSO2 AI Gateway (API Platform 1.2.x) ships as a release bundle. The Compose file reuses its services, adds Context Gateway and a one-shot `register` job.

```bash
cd deploy/gateways/wso2
curl -LO https://github.com/wso2/api-platform/releases/download/ai-gateway/v1.2.0/wso2apip-ai-gateway-1.2.0.zip
unzip wso2apip-ai-gateway-1.2.0.zip
(cd wso2apip-ai-gateway-1.2.0 && ./scripts/setup.sh)     # prints the admin password
export ADMIN_PASSWORD='<password printed by setup.sh>'
docker compose up --build
```

Set `WSO2_GATEWAY_DIR` if the bundle is elsewhere. `ADMIN_USERNAME` defaults to `admin`.

| Registered resource | File | Gateway URL |
|---|---|---|
| MCP proxy | `mcp-proxy.json` | `http://localhost:8080/cx/mcp` |
| REST API | `rest-api.json` | `http://localhost:8080/cx/v1/...` |

`rest-api.json` lists capabilities, spaces, search, graph, documents, related chunks, health and the OpenAPI document. Add operations for `augment`, tables, memories or usage if you need them.

To harden, add the `mcp-auth` policy to `mcp-proxy.json` to reject unauthenticated calls at the edge, and point its key manager (in the bundle's `configs/config.toml`) at the gateway's key set (`.cx/jwks.json`), with issuer `contextgw` and audience `cx`.

To register a running Context Gateway with an existing WSO2 gateway, without Docker:

```bash
cd deploy/gateways/wso2
DIR=. CONTROLLER=http://<gateway>:9090/api/management/v1 ADMIN_USERNAME=admin ADMIN_PASSWORD=... sh register.sh
```

The JSON files point upstream at `http://provider:8080`; change that to your address first.

## Other gateways

| Gateway | How |
|---|---|
| Envoy AI Gateway | Register the MCP endpoint as an MCP backend |
| LiteLLM | Register the MCP server, or point a model route at the chat passthrough |
| No gateway | Agents connect directly with their own token |

These are configuration recipes from the [specification](../reference/specification.md); the repository ships no files for them.
