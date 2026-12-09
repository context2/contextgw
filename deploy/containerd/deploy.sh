#!/bin/bash
# Runs as root on the containerd host: replaces the contextgw container only when the image or its configuration
# changed, then mints a token. The configuration, when there is one, is passed to the gateway as GATEWAY_VALUES.
set -euo pipefail

image=$1
name=contextgw
env_file=/etc/contextgw/contextgw.env
config_file=/etc/contextgw/values.yaml  # the deploy's GATEWAY_VALUES variable; none means the image's own values.yaml
port=$(sed -n 's/^PORT=//p' "$env_file" 2>/dev/null | tail -1 || true)  # the deploy's PORT variable; none means 8080
port=${port:-8080}
[[ "$port" =~ ^[0-9]+$ ]] || { echo "PORT must be a number, not '$port'" >&2; exit 1; }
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
config_hash=none
config_args=()
if [ -s "$config_file" ]; then
  config_hash=$(sha256sum "$config_file" | cut -c1-16)
  config_args=(--env "GATEWAY_VALUES=$(cat "$config_file")")
  # A configuration the gateway cannot read stops the deploy here, while the old container still runs
  ctr run --rm "${config_args[@]}" "$image" "check-$$" cx check || { echo "GATEWAY_VALUES is not a valid configuration; nothing was changed"; exit 1; }
fi
running=$(ctr containers info "$name" 2>/dev/null | grep -o '"contextgw.digest": "[^"]*"' | cut -d'"' -f4 || true)

running_config=$(ctr containers info "$name" 2>/dev/null | grep -o '"contextgw.config": "[^"]*"' | cut -d'"' -f4 || true)

if [ "$running" = "$digest" ] && [ "$running_config" = "$config_hash" ] && [ "$(state)" = RUNNING ]; then
  status=unchanged
  echo "$name already runs $image ($digest) with this configuration"
else
  status=updated
  stop
  if ctr containers info "$name" >/dev/null 2>&1; then ctr containers delete "$name"; fi
  ctr run --detach --net-host --env-file "$env_file" ${config_args[@]+"${config_args[@]}"} \
    --label "contextgw.digest=$digest" --label "contextgw.config=$config_hash" \
    --log-uri file:///var/log/contextgw.log "$image" "$name"
  echo "$name started from $image ($digest)"
fi

for _ in $(seq 120); do
  if curl -fsS "http://127.0.0.1:$port/cx/v1/health" >/dev/null 2>&1; then break; fi
  sleep 2
done
curl -fsS "http://127.0.0.1:$port/cx/v1/health" >/dev/null

token=$(ctr tasks exec --exec-id "token-$(date +%s)-$RANDOM" "$name" cx token me --group admins --ttl "$token_ttl")
printf 'status=%s\ndigest=%s\ntoken=%s\n' "$status" "$digest" "$token" >&3
