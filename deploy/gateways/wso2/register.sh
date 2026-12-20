#!/bin/sh
# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
# Registers Context Gateway with the WSO2 gateway controller: one MCP proxy and one REST API.
set -eu
DIR=${DIR:-/wso2}
for resource in mcp-proxies:mcp-proxy.json rest-apis:rest-api.json; do
  path=${resource%%:*} file=${resource#*:}
  for attempt in $(seq 1 30); do
    status=$(curl -s -o /tmp/out -w '%{http_code}' -X POST "$CONTROLLER/$path" \
      -u "$ADMIN_USERNAME:$ADMIN_PASSWORD" -H 'Content-Type: application/json' -d @"$DIR/$file") || status=000
    case $status in
      2??|409) echo "registered $file ($status)"; break ;;
      000) sleep 2 ;;
      *) echo "failed $file ($status): $(cat /tmp/out)"; exit 1 ;;
    esac
  done
done
