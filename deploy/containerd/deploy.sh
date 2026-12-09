#!/bin/bash
# Runs as root on the containerd host: replaces the contextgw container only when the image changed, then mints a token.
set -euo pipefail

image=$1
name=contextgw
env_file=/etc/contextgw/contextgw.env
token_ttl=315360000  # ten years: the gateway requires an expiry, so this is as close to none as it gets
auth=""
if [ ! -t 0 ]; then IFS= read -r auth || true; fi  # user:token for a private registry, on standard input
exec 3>&1 1>&2

state() { ctr tasks ls | awk -v name="$name" '$1 == name {print $3}'; }

stop() {
  if [ "$(state)" = RUNNING ]; then
    ctr tasks kill --signal SIGTERM "$name"
    for _ in $(seq 60); do [ "$(state)" = RUNNING ] || break; sleep 1; done
    if [ "$(state)" = RUNNING ]; then ctr tasks kill --signal SIGKILL "$name"; sleep 2; fi
  fi
  if [ -n "$(state)" ]; then ctr tasks delete "$name"; fi
}

ctr images pull ${auth:+--user "$auth"} "$image" >/dev/null
digest=$(ctr images ls "name==$image" | awk 'NR == 2 {print $3}')
running=$(ctr containers info "$name" 2>/dev/null | grep -o '"contextgw.digest": "[^"]*"' | cut -d'"' -f4 || true)

if [ "$running" = "$digest" ] && [ "$(state)" = RUNNING ]; then
  status=unchanged
  echo "$name already runs $image ($digest)"
else
  status=updated
  stop
  if ctr containers info "$name" >/dev/null 2>&1; then ctr containers delete "$name"; fi
  ctr run --detach --net-host --env-file "$env_file" --label "contextgw.digest=$digest" \
    --log-uri file:///var/log/contextgw.log "$image" "$name"
  echo "$name started from $image ($digest)"
fi

for _ in $(seq 120); do
  if curl -fsS http://127.0.0.1:8080/cx/v1/health >/dev/null 2>&1; then break; fi
  sleep 2
done
curl -fsS http://127.0.0.1:8080/cx/v1/health >/dev/null

token=$(ctr tasks exec --exec-id "token-$(date +%s)-$RANDOM" "$name" cx token me --group admins --ttl "$token_ttl")
printf 'status=%s\ndigest=%s\ntoken=%s\n' "$status" "$digest" "$token" >&3
