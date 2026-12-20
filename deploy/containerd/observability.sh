#!/bin/bash
# Runs as root on the containerd host: `up` starts OpenObserve and wires the gateway to it, `down` stops it.
set -euo pipefail

action=${1:-}
[ "$action" = up ] || [ "$action" = down ] || { echo "usage: observability.sh up|down" >&2; exit 2; }
name=openobserve
image=${OPENOBSERVE_IMAGE:-public.ecr.aws/zinclabs/openobserve:latest}
memory=${OPENOBSERVE_MEMORY_LIMIT_BYTES:-2147483648}
state=/var/lib/contextgw/openobserve  # the data, and the root credentials once they are made
creds=$state/credentials
wiring=/etc/contextgw/observability.env  # what the gateway's environment file gains while this is on
collector=/etc/contextgw/otel/collector.yaml  # the collector configuration the gateway pod mounts, while this is on
port=5080
for tool in crictl jq curl base64; do
  command -v "$tool" >/dev/null || { echo "$tool is not installed; see deploy/containerd/README.md"; exit 1; }
done
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

remove_pods() {
  local id
  for id in $(crictl ps -aq --label "app=$name"); do crictl stop --timeout 30 "$id" >/dev/null || true; done
  for id in $(crictl pods -q --label "app=$name"); do crictl rmp -f "$id" >/dev/null; done
}

up_now() {  # the pod answers HTTP
  local code
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "http://127.0.0.1:$port/" || true)
  [ "$code" != 000 ] && [ "$code" -lt 500 ]
}

if [ "$action" = down ]; then
  rm -f "$wiring" "$collector"  # the next gateway deploy starts without OTLP_ENDPOINT
  remove_pods
  echo "OpenObserve is stopped; its data stays in $state"
  exit 0
fi

rm -f "$wiring" "$collector"  # only a healthy OpenObserve leaves them behind
mkdir -p "$state/data" && chmod 700 "$state"
fresh=no
if [ ! -s "$creds" ]; then
  # A password of every class OpenObserve asks for, then random characters
  password="Aa1!$(head -c 48 /dev/urandom | base64 | tr -d '=+/\n' | head -c 28)"
  printf 'email=root@contextgw.local\npassword=%s\n' "$password" | (umask 077 && cat > "$creds")
fi
email=$(sed -n 's/^email=//p' "$creds")
password=$(sed -n 's/^password=//p' "$creds")

if ! up_now; then
  fresh=yes
  remove_pods
  crictl pull "$image" >/dev/null
  # The pods' cgroup parent, as deploy.sh finds it: an older crictl has no `runtime-config -o`, so `info` is the fallback
  driver=$(crictl runtime-config -o json 2>/dev/null | jq -r '.linux.cgroupDriver // empty' 2>/dev/null || true)
  [ -n "$driver" ] || driver=$(crictl info -o json 2>/dev/null | jq -r '[.. | .SystemdCgroup? | booleans] | if . == [] then empty elif .[0] then "SYSTEMD" else "CGROUPFS" end' 2>/dev/null || true)
  case "$driver" in
    SYSTEMD) cgroup_parent=contextgw.slice ;;
    CGROUPFS) cgroup_parent=/contextgw ;;
    *) cgroup_parent="" ;;
  esac
  jq -n --arg name "$name" --arg cgroup "$cgroup_parent" '{
    metadata: {name: $name, namespace: "contextgw", uid: ($name + "-" + (now | tostring))},
    labels: {app: $name}, log_directory: "/var/log",
    linux: ({security_context: {namespace_options: {network: 2}}} + if $cgroup == "" then {} else {cgroup_parent: $cgroup} end)
  }' > "$work/pod.json"
  jq -n --arg image "$image" --arg data "$state/data" --arg email "$email" --arg password "$password" \
    --argjson mem "$memory" '{
    metadata: {name: "openobserve"}, image: {image: $image}, labels: {app: "openobserve"}, log_path: "openobserve.log",
    envs: [{key: "ZO_DATA_DIR", value: "/data"}, {key: "ZO_ROOT_USER_EMAIL", value: $email},
           {key: "ZO_ROOT_USER_PASSWORD", value: $password}],
    linux: {resources: {memory_limit_in_bytes: $mem}, security_context: {namespace_options: {network: 2}}},
    mounts: [{container_path: "/data", host_path: $data, readonly: false}]
  }' > "$work/container.json"
  pod=$(crictl runp "$work/pod.json")
  cid=$(crictl create "$pod" "$work/container.json" "$work/pod.json")
  crictl start "$cid" >/dev/null
  echo "OpenObserve started from $image"
fi

ready=no
for _ in $(seq 60); do
  if up_now; then ready=yes; break; fi
  sleep 2
done
if [ "$ready" != yes ]; then
  echo "OpenObserve did not answer on port $port; its last log lines:"
  crictl logs --tail 30 "$(crictl ps -aq --label "app=$name" | head -1)" || true
  exit 1
fi

mkdir -p "$(dirname "$collector")"
cat > "$collector" <<'YAML'
# Written by deploy/containerd/observability.sh while OpenObserve is on: forwards traces, audit events and metrics to it.
receivers:
  otlp:
    protocols:
      http:
        endpoint: 127.0.0.1:4318
processors:
  memory_limiter:
    check_interval: 1s
    limit_mib: 200
  batch: {}
exporters:
  otlphttp:
    endpoint: ${env:OTLP_ENDPOINT}
    headers:
      Authorization: Basic ${env:OPENOBSERVE_BASIC}
service:
  telemetry:
    logs:
      level: warn
    metrics:
      level: none
  pipelines:
    traces:
      receivers: [otlp]
      processors: [memory_limiter, batch]
      exporters: [otlphttp]
    logs:
      receivers: [otlp]
      processors: [memory_limiter, batch]
      exporters: [otlphttp]
    metrics:
      receivers: [otlp]
      processors: [memory_limiter, batch]
      exporters: [otlphttp]
YAML
chmod 644 "$collector"
printf 'OTLP_ENDPOINT=http://127.0.0.1:%s/api/default\nOPENOBSERVE_BASIC=%s\n' "$port" \
  "$(printf '%s:%s' "$email" "$password" | base64 | tr -d '\n')" | (umask 077 && cat > "$wiring")
echo "the gateway will send traces, audit events and metrics to OpenObserve on port $port"

# The sign-in goes to the chat space once, when OpenObserve is started: a deploy that finds it running says nothing
if [ "$fresh" = yes ]; then
  if [ -n "${GOOGLE_CHAT_WEBHOOK:-}" ]; then
    host=$(hostname -f 2>/dev/null || hostname)
    jq -n --arg url "http://$host:$port" --arg email "$email" --arg password "$password" \
      '{text: ("OpenObserve is running for Context Gateway.\nURL: " + $url + "\nEmail: " + $email + "\nPassword: " + $password)}' |
      curl -sS --fail --max-time 20 -H 'Content-Type: application/json; charset=UTF-8' -d @- "$GOOGLE_CHAT_WEBHOOK" >/dev/null ||
      echo "the sign-in could not be posted to GOOGLE_CHAT_WEBHOOK; read it on the host in $creds"
  else
    echo "GOOGLE_CHAT_WEBHOOK is not set, so the sign-in was not sent; read it on the host in $creds"
  fi
fi
