# WSO2 AI Gateway x Context Gateway

The WSO2 AI Gateway (API Platform, 1.2.x) comes as a release bundle. Its setup script generates admin credentials, TLS certificates and encryption keys. This compose file reuses that bundle's own services unchanged. It adds Context Gateway and a one-shot `register` job that publishes it to the gateway.

## Run

```bash
cd deploy/gateways/wso2

# 1. Get the gateway bundle and run its setup once (prints the admin password).
curl -LO https://github.com/wso2/api-platform/releases/download/ai-gateway/v1.2.0/wso2apip-ai-gateway-1.2.0.zip
unzip wso2apip-ai-gateway-1.2.0.zip
(cd wso2apip-ai-gateway-1.2.0 && ./scripts/setup.sh)

# 2. Start everything.
export ADMIN_PASSWORD='<password printed by setup.sh>'
docker compose up --build
```

If the bundle is unpacked somewhere else, set `WSO2_GATEWAY_DIR` to that folder.

## What gets registered

| Resource | File | Gateway URL |
|---|---|---|
| MCP proxy | `mcp-proxy.json` | `http://localhost:8080/cx/mcp` |
| REST API | `rest-api.json` | `http://localhost:8080/cx/v1/...` |

Send the agent's bearer token with every call. Context Gateway validates it again and decides what the agent may read. The gateway decides only whether the agent may reach Context Gateway at all.

## Hardening

Add the `mcp-auth` policy to `mcp-proxy.json` to reject unauthenticated calls at the edge. Point its key manager (in the bundle's `configs/config.toml`) at the same identity provider as Context Gateway.

## Without Docker

Register a running Context Gateway with an existing gateway:

```bash
DIR=. CONTROLLER=http://<gateway>:9090/api/management/v1 ADMIN_USERNAME=admin ADMIN_PASSWORD=... sh register.sh
```
