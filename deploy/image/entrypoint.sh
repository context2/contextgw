#!/bin/bash
# Starts the bundled services on 127.0.0.1 and the gateway; the container exits with the code of the first process to exit.
set -u
sync=""
if [ -n "${BLOB_URL:-}" ]; then
  python -m contextgw.providers.blob pull || exit 1
  python -m contextgw.providers.blob watch &
  sync=$!
  trap 'wait "$sync"; exit 143' TERM INT
fi
mkdir -p "$(python -c 'import site; print(site.getusersitepackages())')"  # modules install here; Python searches it only if it exists at startup
valkey-server --bind 127.0.0.1 --port 6379 --save "" --appendonly no --dir /tmp &
nats-server --addr 127.0.0.1 --port 4222 &
opa run --server --addr=127.0.0.1:8181 --log-level=error /etc/contextgw/opa/contextgw.rego /etc/contextgw/opa/data.json &
if [ -n "${OTLP_ENDPOINT:-}" ]; then
  otelcol --config /etc/contextgw/otel/collector.yaml &
  export OTLP_ENDPOINT=http://127.0.0.1:4318
fi
cx "$@" &
wait -n
code=$?
if [ -n "$sync" ]; then
  kill -TERM "$sync" 2>/dev/null
  wait "$sync"
fi
exit $code
