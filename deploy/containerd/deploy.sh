#!/bin/bash
# Runs as root on the containerd host: replaces the contextgw pod with the given image through crictl.
set -euo pipefail

image=$1
name=contextgw
env_file=/etc/contextgw/contextgw.env
config_file=/etc/contextgw/values.yaml  # the deploy's GATEWAY_VALUES variable; none means the image's own values.yaml
port=$(sed -n 's/^PORT=//p' "$env_file" 2>/dev/null | tail -1 || true)  # the deploy's PORT variable; none means 8080
port=${port:-8080}
[[ "$port" =~ ^[0-9]+$ ]] || { echo "PORT must be a number, not '$port'" >&2; exit 1; }
log_file=/var/log/contextgw.log
cache=/var/lib/contextgw/cache
otel_file=/etc/contextgw/otel/collector.yaml  # written by observability.sh while OpenObserve is on: the gateway's collector uses it
[ -s "$otel_file" ] || otel_file=""
auth=""
if [ ! -t 0 ]; then IFS= read -r auth || true; fi  # user:token for a private registry, on standard input
exec 3>&1 1>&2

for tool in crictl jq curl; do
  command -v "$tool" >/dev/null || { echo "$tool is not installed; see deploy/containerd/README.md"; exit 1; }
done
work=$(mktemp -d)
# The pods' cgroup parent, in the form containerd's cgroup driver expects; none if it does not say
driver=$(crictl runtime-config -o json 2>/dev/null | jq -r '.linux.cgroupDriver // empty' 2>/dev/null || true)
[ -n "$driver" ] || driver=$(crictl info -o json 2>/dev/null | jq -r '[.. | .SystemdCgroup? | booleans] | if . == [] then empty elif .[0] then "SYSTEMD" else "CGROUPFS" end' 2>/dev/null || true)
case "$driver" in
  SYSTEMD) cgroup_parent=contextgw.slice ;;
  CGROUPFS) cgroup_parent=/contextgw ;;
  *) cgroup_parent="" ;;
esac
trap 'rm -rf "$work"' EXIT

# pod_config <name> <app label> <log directory> [annotations json]: a host-network pod (mode 2), so no CNI is needed
pod_config() {
  jq -n --arg name "$1" --arg app "$2" --arg logdir "$3" --argjson annotations "${4:-{\}}" --arg cgroup "$cgroup_parent" '{
    metadata: {name: $name, namespace: "contextgw", uid: ($name + "-" + (now | tostring))},
    labels: {app: $app}, annotations: $annotations, log_directory: $logdir,
    linux: ({security_context: {namespace_options: {network: 2}}} + if $cgroup == "" then {} else {cgroup_parent: $cgroup} end)
  }'
}

# The environment file and the configuration as CRI envs: [{key, value}]
envs() {
  jq -Rn --rawfile values "${1:-/dev/null}" --arg with_values "${1:+yes}" '
    [inputs | select(test("^[A-Za-z_][A-Za-z0-9_]*=")) | capture("^(?<key>[^=]+)=(?<value>.*)$")]
    + (if $with_values == "yes" then [{key: "GATEWAY_VALUES", value: ($values | rtrimstr("\n"))}] else [] end)
  ' < "$env_file"
}

remove_pods() {  # remove_pods <app label>: stops the containers gracefully, then removes their pods
  local id
  for id in $(crictl ps -aq --label "app=$1"); do crictl stop --timeout 60 "$id" >/dev/null || true; done
  for id in $(crictl pods -q --label "app=$1"); do crictl rmp -f "$id" >/dev/null; done
}

[ -f "$env_file" ] || : > "$env_file"
crictl pull ${auth:+--creds "$auth"} "$image" >/dev/null
digest=$(crictl inspecti -o json "$image" | jq -r '.status.repoDigests[0] // .status.id | sub("^.*@"; "")')
values_file=""
if [ -s "$config_file" ]; then
  values_file=$config_file
  # A configuration the gateway cannot read stops the deploy here, while the old container still runs
  remove_pods "$name-check"
  pod_config "$name-check" "$name-check" "$work" > "$work/check-pod.json"
  jq -n --arg image "$image" --argjson envs "$(envs "$values_file")" '{
    metadata: {name: "check"}, image: {image: $image}, command: ["cx", "check"], envs: $envs,
    linux: {security_context: {namespace_options: {network: 2, pid: 1}}},
    labels: {app: "contextgw-check"}, log_path: "check.log"
  }' > "$work/check.json"
  pod=$(crictl runp "$work/check-pod.json")
  cid=$(crictl create "$pod" "$work/check.json" "$work/check-pod.json")
  crictl start "$cid" >/dev/null
  for _ in $(seq 120); do
    [ "$(crictl inspect -o go-template --template '{{.status.state}}' "$cid")" = CONTAINER_EXITED ] && break
    sleep 1
  done
  code=$(crictl inspect -o go-template --template '{{.status.exitCode}}' "$cid")
  [ "$code" = 0 ] || crictl logs "$cid" || true
  crictl rmp -f "$pod" >/dev/null
  [ "$code" = 0 ] || { echo "GATEWAY_VALUES is not a valid configuration; nothing was changed"; exit 1; }
fi

# The last healthy image and its configuration: the rollback target, and the one older image that is kept
state_dir=/var/lib/contextgw/last-good
last_image=$(cat "$state_dir/image" 2>/dev/null || true)
if [ -z "$last_image" ]; then  # no record yet: the image of the running gateway, if any
  last_image=$(crictl ps --label "app=$name" -o json | jq -r '.containers[0].image.image // empty' 2>/dev/null || true)
fi

# start_gateway <image> <values file or empty>: starts the pod and sets cid; returns explicitly, as set -e is off here
start_gateway() {
  local img=$1 values=$2 dig hash=none pod
  dig=$(crictl inspecti -o json "$img" | jq -r '.status.repoDigests[0] // .status.id | sub("^.*@"; "")') || return 1
  [ -z "$values" ] || hash=$(sha256sum "$values" | cut -c1-16)
  pod_config "$name" "$name" "$(dirname "$log_file")" \
    "$(jq -n --arg d "$dig" --arg c "$hash" '{"contextgw.digest": $d, "contextgw.config": $c}')" > "$work/pod.json" || return 1
  jq -n --arg image "$img" --arg cache "$cache" --arg otel "$otel_file" --arg log "$(basename "$log_file")" \
    --argjson envs "$(envs "$values")" '{
    metadata: {name: "contextgw"}, image: {image: $image}, envs: $envs, labels: {app: "contextgw"}, log_path: $log,
    linux: {security_context: {namespace_options: {network: 2, pid: 1}}},
    mounts: ([{container_path: "/data/cache", host_path: $cache, readonly: false}]
      + if $otel == "" then [] else [{container_path: "/etc/contextgw/otel/collector.yaml", host_path: $otel, readonly: true}] end)
  }' > "$work/container.json" || return 1
  pod=$(crictl runp "$work/pod.json") || return 1
  cid=$(crictl create "$pod" "$work/container.json" "$work/pod.json") || return 1
  crictl start "$cid" >/dev/null || return 1
  echo "$name started from $img ($dig)"
}

healthy() {  # ten minutes: the first start downloads the models
  for _ in $(seq 300); do
    if curl -fsS "http://127.0.0.1:$port/cx/v1/health" >/dev/null 2>&1; then return 0; fi
    sleep 2
  done
  return 1
}

# Every deploy starts clean; data lives in the bucket and database, and the models cache stays on the host
mkdir -p "$cache" && chown 10001:10001 "$cache"  # 10001 is the gateway's user in the image
remove_pods "$name"
rm -f "$log_file"

if ! { start_gateway "$image" "$values_file" && healthy; }; then
  echo "$image did not become healthy; its last log lines:"
  [ -z "${cid:-}" ] || crictl logs --tail 50 "$cid" || true
  remove_pods "$name"
  if [ -z "$last_image" ] || [ "$last_image" = "$image" ]; then
    echo "no earlier image to roll back to"; exit 1
  fi
  echo "rolling back to $last_image"
  last_values=""
  [ ! -s "$state_dir/values.yaml" ] || last_values=$state_dir/values.yaml
  rm -f "$log_file"; cid=""
  if start_gateway "$last_image" "$last_values" && healthy; then
    echo "rolled back to $last_image; the deploy of $image failed"
  else
    echo "the rollback to $last_image failed too; the gateway is down"
  fi
  exit 1  # the deploy failed either way, so the workflow does too
fi

# This image is now the last good one: record it with its configuration
mkdir -p "$state_dir" && chmod 700 "$state_dir"
printf '%s\n' "$image" > "$state_dir/image"
if [ -n "$values_file" ]; then install -m 600 "$values_file" "$state_dir/values.yaml"; else rm -f "$state_dir/values.yaml"; fi

# Keep this image and the previous one (n-1) for a rollback; older gateway images are not needed any more
crictl images -o json | jq -r --arg keep "$image" --arg prev "$last_image" '
  .images[] | select(any(.repoTags[]?; startswith("ghcr.io/context2/cxt2/gateway:"))
    and (.repoTags | index($keep) | not) and ($prev == "" or (.repoTags | index($prev) | not))) | .id' |
  while read -r old; do crictl rmi "$old" >/dev/null && echo "removed $old"; done || true

status=updated
printf 'status=%s\ndigest=%s\n' "$status" "$digest" >&3
