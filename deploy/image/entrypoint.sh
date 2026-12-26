#!/bin/bash
# Starts the bundled services and the gateway; on TERM the gateway drains first, and any process exiting stops them all.
set -u
DRAIN=25  # terminationGracePeriodSeconds (45) less the preStop pause (10), with room to stop the services
stopping=""
trap 'stopping=1' TERM INT

# Each one runs in its own session, so a signal to the container reaches only this script, which stops them in order.
start() {
  setsid "$@" &
}

# Sends TERM, waits up to $2 seconds, then KILL; returns the process's exit code.
stop() {
  local pid=$1 code
  kill -TERM "$pid" 2>/dev/null
  (sleep "$2"; kill -KILL "$pid" 2>/dev/null) &
  local timer=$!
  while :; do
    wait "$pid"
    code=$?
    kill -0 "$pid" 2>/dev/null || break  # still running: the wait was cut short by a signal to this script
  done
  { kill -KILL "$timer"; wait "$timer"; } 2>/dev/null
  return "$code"
}

sync=""
if [ -n "${BLOB_URL:-}" ]; then
  python -m contextgw.providers.blob pull || exit 1
  start python -m contextgw.providers.blob watch
  sync=$!
fi
if [ -n "${TIKTOKEN_CACHE_DIR:-}" ] && [ -d /opt/models/tiktoken ]; then  # the image's encodings, on local disk
  mkdir -p "$TIKTOKEN_CACHE_DIR" && cp -n /opt/models/tiktoken/* "$TIKTOKEN_CACHE_DIR"/ 2>/dev/null
fi
# modules install here; an empty folder is removed, so Python does not search the data folder on every import
rmdir "$(python -S -c 'import site; print(site.getusersitepackages())')" 2>/dev/null
start valkey-server --bind 127.0.0.1 --port 6379 --save "" --appendonly no --dir /tmp
services="$!"
start nats-server --addr 127.0.0.1 --port 4222
services="$services $!"
start opa run --server --addr=127.0.0.1:8181 --log-level=error /etc/contextgw/opa/contextgw.rego \
  /etc/contextgw/opa/data.json
services="$services $!"
if [ -n "${OTLP_ENDPOINT:-}" ]; then
  start otelcol --config /etc/contextgw/otel/collector.yaml
  services="$services $!"
  export OTLP_ENDPOINT=http://127.0.0.1:4318
fi
start cx "$@"
gateway=$!

exited=""
while [ -z "$stopping" ] && [ -z "$exited" ]; do
  for pid in $gateway $services $sync; do
    kill -0 "$pid" 2>/dev/null || { exited=$pid; break; }
  done
  [ -n "$exited" ] || { sleep 1 & wait $!; }  # a TERM or INT ends this wait at once
done

stop "$gateway" "$DRAIN"
code=$?
if [ -n "$exited" ] && [ "$exited" != "$gateway" ]; then
  echo "a bundled service (pid $exited) stopped; stopping the gateway" >&2
  [ "$code" -ne 0 ] || code=1
fi
for pid in $services $sync; do
  kill -TERM "$pid" 2>/dev/null  # all at once, so they stop side by side
done
for pid in $services $sync; do
  stop "$pid" 5
done
exit "$code"
