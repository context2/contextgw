# Context Gateway on containerd

The `deploy-containerd` workflow runs the image on a host with containerd, through a self-hosted GitHub Actions runner on that
host. It starts only by hand: Actions, deploy, then Run workflow with **Use workflow from** set to a release tag such as `v0.1.0`. That release's image is deployed, and there is nothing to type. From a branch it deploys `latest`. Only tags made after this workflow change carry it, so use the newest tag.

Each run:

1. Writes the environment file `/etc/contextgw/contextgw.env` (mode 600) on the host, and the repository variable `GATEWAY_VALUES`, if set, to `/etc/contextgw/values.yaml` (mode 600).
2. Checks that configuration with `cx check` in a throwaway pod. If it is not valid, the run fails and the old container keeps running.
3. Pulls `ghcr.io/context2/cxt2/gateway:<version>` (the tag without its `v`) with `crictl pull`, signed in with the run's `GITHUB_TOKEN`, so a private package works. The previous pod and its log are removed, a new pod (on the host network) starts the container from the image with the configuration passed as `GATEWAY_VALUES`, and, once it is healthy, the older gateway images are deleted except the previous one (n-1), kept for a rollback. Nothing is kept in the container: the data lives in the bucket and the database. The downloaded models are kept in `/var/lib/contextgw/cache` on the host, so only the first deploy waits for them (up to ten minutes).
4. Waits for `/cx/v1/health`. If the new image does not start or is not healthy within ten minutes, the deploy rolls back: it starts the last good image again with the configuration it ran with (kept in `/var/lib/contextgw/last-good`), and the run fails. Otherwise it records the image as the last good one.

## Host

- A self-hosted runner, with the label `self-hosted`.
- containerd with its CRI plugin enabled, `crictl`, `jq` and `curl` (see [Installing crictl](#installing-crictl)).
- Access to `registry.k8s.io`, where containerd pulls the pod sandbox (`pause`) image on the first deploy.
- The runner's user has passwordless `sudo`.
- The container uses the host network: the gateway listens on port 8080, or on the `PORT` variable below, and Valkey, NATS and OPA on `127.0.0.1`
  ports 6379, 4222 and 8181. Those ports must be free.
- Logs go to `/var/log/contextgw.log`, in the CRI log format. `sudo crictl logs -f $(sudo crictl ps -q --label app=contextgw)` follows them.

## Installing crictl

Run these on the VM, as a user with `sudo`. They assume containerd is already installed and running.

```bash
# crictl, from the Kubernetes cri-tools releases
VERSION=v1.37.0
ARCH=$(dpkg --print-architecture 2>/dev/null || uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/')
curl -fsSL "https://github.com/kubernetes-sigs/cri-tools/releases/download/$VERSION/crictl-$VERSION-linux-$ARCH.tar.gz" \
  | sudo tar -xz -C /usr/local/bin crictl

# Point crictl at containerd
sudo tee /etc/crictl.yaml >/dev/null <<'EOF'
runtime-endpoint: unix:///run/containerd/containerd.sock
image-endpoint: unix:///run/containerd/containerd.sock
timeout: 30
EOF

# jq builds the pod and container configurations
sudo apt-get update && sudo apt-get install -y jq curl   # or: sudo dnf install -y jq curl

# containerd from Docker's packages ships with its CRI plugin disabled: write a full default configuration to enable it
if grep -qs 'disabled_plugins.*cri' /etc/containerd/config.toml; then
  sudo cp /etc/containerd/config.toml /etc/containerd/config.toml.bak
  containerd config default | sudo tee /etc/containerd/config.toml >/dev/null
  sudo systemctl restart containerd
fi

# Check: both commands must succeed
sudo crictl version
sudo crictl info | jq '.status.conditions[] | select(.type == "RuntimeReady")'
```

`crictl info` may report `NetworkReady` as false because no CNI plugin is installed. That is fine: the gateway's pod uses the host network.

## Repository secrets

| Secret | Value |
|---|---|
| `DB_DSN` | PostgreSQL connection string, for a database with the pgvector extension |
| `BLOB_URL`, `BLOB_ACCESS_KEY`, `BLOB_SECRET_KEY` | The bucket that keeps `/data`, optional |

| `GOOGLE_CHAT_WEBHOOK` | A Google Chat webhook URL that receives the OpenObserve sign-in, optional |

Without `BLOB_*`, `/data` lives in the container and is lost when the image is updated.

## Repository variable

| Variable | Value |
|---|---|
| `PORT` | The port the gateway listens on, optional. The default is 8080. The host network is shared, so the port must be free. A port below 1024 needs `sysctl net.ipv4.ip_unprivileged_port_start=80` (or lower) on the host, because the container does not run as root. |
| `GATEWAY_VALUES` | The text of your `values.yaml`, optional. Without it the image's own `values.yaml` applies. |

| `ENABLE_OBSERVABILITY` | `true` starts OpenObserve on the host and sends the gateway's traces, audit events and metrics to it (see [Observability](#observability)). Anything else, or unset, stops it. |
| `OPENOBSERVE_IMAGE` | The OpenObserve image, optional. The default is `public.ecr.aws/zinclabs/openobserve:latest`. |

Change the variable, then run the deploy: the gateway is replaced only when the image or this text changed. Variables are not secret and appear in the workflow's settings, so write secrets in it as `env:NAME` and keep their values in the repository secrets and the environment file.

## Observability

Each run has two jobs: `observability`, then `containerd` (the gateway). The first reads the `ENABLE_OBSERVABILITY` variable:

- `true`: `deploy/containerd/observability.sh up` runs OpenObserve in its own pod on the host network, on port 5080, with its data in `/var/lib/contextgw/openobserve/data` and a 2 GiB memory limit (`OPENOBSERVE_MEMORY_LIMIT_BYTES` changes it on the host). The gateway deploy that follows gets `OTLP_ENDPOINT` and a collector configuration that signs in to it, so `values.yaml` needs no `telemetry.otlp_endpoint`. Add `metrics: {enabled: true}` to `GATEWAY_VALUES` to send metrics too.
- anything else: `observability.sh down` stops the OpenObserve pod and removes that wiring, so the gateway deploy that follows runs as before. The data and the sign-in stay on the host, so turning it on again keeps them.

The root sign-in is made on the first start (`root@contextgw.local` and a random password, kept in `/var/lib/contextgw/openobserve/credentials`, mode 600). Each time OpenObserve is started, not when a deploy finds it running, the URL, email and password are posted to the `GOOGLE_CHAT_WEBHOOK` secret. Without it, read the file on the host. A chat message keeps the password for as long as the space keeps messages: use a private space, and change the password in OpenObserve afterwards if that matters.

OpenObserve listens on every address of the host, so close port 5080 to the networks that should not reach it, or put a proxy with TLS in front. If it does not start, the job fails and shows its last log lines, and the gateway still deploys without it.
