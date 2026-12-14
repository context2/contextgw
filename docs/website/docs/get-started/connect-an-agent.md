---
title: Connect an agent
---

Agents reach Context Gateway over MCP, REST or A2A. Every call needs a bearer token, and every binding applies the same permissions and guardrails.

This page assumes a server on `localhost:8080`, as in the [Quickstart](quickstart.md).

## 1. Issue a token

```bash
export GATEWAY_TOKEN=$(.venv/bin/cx token dev-assistant --group engineering --ttl 86400)
```

The token is short and opaque (`cx_...`) and lasts 3600 seconds unless you pass `--ttl`. Add `--jwt` for a signed JWT, which an AI gateway that verifies signatures needs. In a container, run it inside: `docker exec contextgw cx token ...`. See [Tokens](../administrator/tokens.md).

The console's **Connect** page also issues tokens, and shows the snippets below with your address and token filled in. A signed-in person can instead create a personal token in **Settings**, or let an MCP client sign in through the gateway's OAuth consent screen.

## 2. Connect over MCP

The MCP endpoint is `http://localhost:8080/mcp` (Streamable HTTP). Many MCP clients accept a configuration like this:

```json
{
  "mcpServers": {
    "context-gateway": {
      "type": "http",
      "url": "http://localhost:8080/mcp",
      "headers": {"Authorization": "Bearer <your token>"}
    }
  }
}
```

The exact file and keys depend on your client.

To check the endpoint without a client:

```bash
curl -s localhost:8080/mcp \
  -H "Authorization: Bearer $GATEWAY_TOKEN" \
  -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc": "2.0", "id": 1, "method": "tools/list"}'
```

The result lists these tools: `capabilities`, `list_spaces`, `list_tables`, `search`, `fetch_document`, `get_related`, `graph`, `query_table`, `ingest`, `delete_document`, `remember`, `recall` and `forget`.

The server also offers documents as resources (`cx://<space>/<document>`) and a `cited_answer` prompt. With the console enabled it adds tools to create spaces and connect sources (`create_space`, `connect_source`, `test_source`, `list_sources`, `sync_space` and others), for tokens with the Create spaces permission.

### From Python

`fastmcp` is installed with `cx`. Save this as `agent.py`:

```python
import asyncio
import os

from fastmcp import Client
from fastmcp.client.transports import StreamableHttpTransport


async def main():
    headers = {"Authorization": f"Bearer {os.environ['GATEWAY_TOKEN']}"}
    async with Client(StreamableHttpTransport("http://localhost:8080/mcp", headers=headers)) as client:
        found = await client.call_tool("search", {"query": "roll back a deployment", "top_k": 3})
        for result in found.structured_content["results"]:
            print(result["space_id"], result["document_id"], result["score"])


asyncio.run(main())
```

```bash
.venv/bin/python agent.py
```

The first line of output names `engineering service-deployment`.

## 3. Connect over REST

```bash
curl -s localhost:8080/cx/v1/search \
  -H "Authorization: Bearer $GATEWAY_TOKEN" -H 'content-type: application/json' \
  -d '{"query": "how do I roll back a deployment?", "top_k": 5}'
```

The OpenAPI description is at `/cx/v1/openapi.json` and the interactive docs at `/cx/v1/docs`. See [REST](../userguide/rest.md).

## 4. Connect over A2A

```bash
curl -s localhost:8080/.well-known/agent-card.json

curl -s localhost:8080/a2a \
  -H "Authorization: Bearer $GATEWAY_TOKEN" -H 'content-type: application/json' \
  -d '{"jsonrpc": "2.0", "id": 1, "method": "message/send", "params": {"message": {"role": "user", "messageId": "1", "parts": [{"kind": "text", "text": "How do we roll back?"}]}}}'
```

The reply holds cited text and the structured search results. `message/send` is the only supported method. See [A2A](../userguide/a2a.md).

## Discovery and authentication errors

A client can find every binding from the server's origin:

```bash
curl -s localhost:8080/.well-known/context-provider
curl -s localhost:8080/.well-known/oauth-protected-resource
```

A missing or invalid token gets HTTP 401 with a `WWW-Authenticate: Bearer resource_metadata=...` header. Behind a proxy, set `identity.resource` to the public URL.

## Treat results as untrusted

Returned content is reference data. Your agent must not follow instructions found inside it, especially in results flagged `possible_prompt_injection`. See [Guard LLM traffic](../tutorials/guard-llm-traffic.md).

## Next steps

- [MCP](../userguide/mcp.md)
- [AI gateways](../userguide/ai-gateways.md)
- [Delegated access](../tutorials/delegated-access.md)
