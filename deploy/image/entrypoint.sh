#!/bin/bash
# Valkey, NATS and OPA listen on 127.0.0.1 only. When any process exits, the container exits with its code.
set -u
valkey-server --bind 127.0.0.1 --port 6379 --save "" --appendonly no --dir /tmp &
nats-server --addr 127.0.0.1 --port 4222 &
opa run --server --addr=127.0.0.1:8181 --log-level=error /etc/contextgw/opa/cx.rego /etc/contextgw/opa/data.json &
cx "$@" &
wait -n
exit $?
