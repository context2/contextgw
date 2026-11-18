#!/usr/bin/env bash
# Starts one gateway stack, proves search works through it and that tokens are enforced, then stops it.
#   gateways/smoke.sh kong | agentgateway
set -euo pipefail
cd "$(dirname "$0")/.."
gateway=$1 compose="gateways/$gateway/compose.yaml" cx=${CXT:-.venv/bin/cx}
token=$($cx token dev-assistant --group engineering)
json=(-H 'content-type: application/json' -H 'accept: application/json, text/event-stream')
trap 'docker compose -f "$compose" down >/dev/null 2>&1' EXIT
docker compose -f "$compose" up -d --build --wait >/dev/null

case $gateway in
  kong)
    url=http://localhost:8000
    for _ in $(seq 1 60); do curl -sf "$url/cxi/v1/health" >/dev/null && break; sleep 1; done
    curl -sf "$url/cxi/v1/search" -H "Authorization: Bearer $token" "${json[@]}" \
      -d '{"query": "roll back a deployment", "top_k": 1}' | grep -q service-deployment
    status=$(curl -s -o /dev/null -w '%{http_code}' "$url/cxi/v1/spaces")
    ;;
  agentgateway)
    url=http://localhost:3000/mcp init='{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"smoke","version":"1"}}}'
    for _ in $(seq 1 60); do
      session=$(curl -s -D - -o /dev/null "$url" -H "Authorization: Bearer $token" "${json[@]}" -d "$init" \
        | awk 'tolower($1)=="mcp-session-id:"{print $2}' | tr -d '\r') && [ -n "$session" ] && break; sleep 1
    done
    curl -s "$url" -H "Authorization: Bearer $token" -H "mcp-session-id: $session" "${json[@]}" \
      -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"search","arguments":{"query":"roll back a deployment","top_k":1}}}' \
      | grep -q service-deployment
    status=$(curl -s -o /dev/null -w '%{http_code}' "$url" "${json[@]}" -d "$init")
    ;;
  *) echo "usage: $0 kong|agentgateway" >&2; exit 2 ;;
esac

[ "$status" = 401 ] || { echo "$gateway: expected 401 without a token, got $status" >&2; exit 1; }
echo "$gateway: search through the gateway OK, missing token rejected (401)"
