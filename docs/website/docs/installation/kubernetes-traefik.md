---
title: Deploy on Kubernetes with Traefik
---

The overlays in `deploy/kubernetes` run Context Gateway on any Kubernetes cluster, k3s included, behind Traefik, with cert-manager for TLS certificates. `deploy/kubernetes-observability` adds OpenObserve for traces, audit events and metrics. They build on the [Kubernetes spec](kubernetes.md) with Kustomize, and the `deploy-kubernetes` workflow applies them for you. It is the same deployment on k3s and on other clusters: only where Traefik and the volumes come from differs.

:::caution
These overlays have not been proven on a real cluster. Treat them as a starting point and test them before you rely on them.
:::

## What it adds to the base

| Change | Why |
|---|---|
| ReadWriteOnce volume and `Recreate` updates | Works with the default StorageClass of any cluster, such as k3s's `local-path`. One pod uses the volume at a time |
| Image pinned to a release tag | An update is a change to `newTag` in `deploy/kubernetes/kustomization.yaml`, or a deploy from a tag |
| `values.yaml` in a ConfigMap, passed as `GATEWAY_VALUES` | A change rolls the pod, because the ConfigMap name carries a hash |
| An Ingress with a `cert-manager.io/cluster-issuer` annotation | Traefik routes the host and cert-manager makes the certificate |
| The `contextgw` Secret removed | You or the workflow make it, so a placeholder in git never overwrites it |
| With OpenObserve: a StatefulSet, Service, Ingress and network policy | The namespace denies ingress by default, so OpenObserve needs its own allow rule |
| With OpenObserve: a collector configuration mounted into the gateway pod | The collector in the image signs in to OpenObserve and forwards traces, audit events and metrics |

## Requirements

- A cluster with a default StorageClass and a way to reach ports 80 and 443 on it from outside
- Traefik. k3s has it. On another cluster the workflow installs it with Helm, so the runner needs `helm` there, and the cluster needs a LoadBalancer or a node address that takes ports 80 and 443
- A GitHub Actions runner with the label `kubernetes`, with `kubectl` and a kubeconfig for the cluster. For a fresh k3s VM, see [Prepare a k3s VM](#prepare-a-k3s-vm)
- DNS `A` records for the gateway's host and for OpenObserve's host, pointing at the cluster's address. Nothing else there may use ports 80 and 443, such as Caddy.
- PostgreSQL with pgvector reachable from the cluster
- Outbound HTTPS from the VM and the pod: to the registries and Hugging Face, and for Let's Encrypt

Run every command from the repository root.

## Prepare a k3s VM

For a cluster you already have, skip to the runner. On a fresh VM, do this once before the first `deploy-kubernetes` run.

### Size and system

| Item | What to use |
|---|---|
| OS | Ubuntu 24.04 or 22.04 LTS, or Debian 12. The image is built for `amd64` and `arm64` |
| Size | 4 vCPUs, 8 GB of RAM and 60 GB of disk is a sensible start. The gateway asks for 1 GiB and is limited to 3 GiB, OpenObserve is limited to 2 GiB, and k3s, Traefik and cert-manager take about 1 GB. These are my estimates, not measurements |
| Access | A user with `sudo`, and SSH |
| Clock | Time synchronisation on (`chrony` or `systemd-timesyncd`). Certificates and tokens fail with a wrong clock |
| Public IP | One, with DNS `A` records for the gateway's host and OpenObserve's host pointing at it, before the first deploy |

### Packages

```bash
sudo apt-get update
sudo apt-get install -y curl ca-certificates jq git tar
```

The workflow uses `curl` and `jq`. `git` is for the runner's checkout. `kubectl` comes with k3s. On a cluster without Traefik, the runner also needs `helm`.

### Network

| Direction | Ports and hosts |
|---|---|
| Inbound, from anywhere | 80 and 443. Port 80 must stay open, since Let's Encrypt checks it |
| Inbound, from your address only | 22 for SSH |
| Closed from outside | 6443 (the Kubernetes API), 5080 and 5081 (OpenObserve) |
| Outbound HTTPS | `get.k3s.io`, `github.com`, `api.github.com`, `objects.githubusercontent.com`, `ghcr.io`, `quay.io`, `registry.k8s.io`, `docker.io` and `registry-1.docker.io`, `public.ecr.aws`, `huggingface.co`, `acme-v02.api.letsencrypt.org`, your identity provider and your database host |

Nothing else may listen on ports 80 and 443, such as Caddy, nginx or Apache: k3s's Traefik takes them. Stop and disable those first (`sudo systemctl disable --now caddy`).

With `ufw` on, k3s also needs its pod and service ranges allowed:

```bash
sudo ufw allow 80,443/tcp
sudo ufw allow from 10.42.0.0/16 to any
sudo ufw allow from 10.43.0.0/16 to any
```

### Install k3s

```bash
curl -sfL https://get.k3s.io | sh -
sudo k3s kubectl get nodes                  # the node is Ready
sudo k3s kubectl -n kube-system get pods    # traefik and its svclb pods run
```

k3s installs with Traefik, the `local-path` storage class and its service load balancer by default, which these overlays use. Do not pass `--disable traefik`. To pin a version, set `INSTALL_K3S_VERSION` before the command.

### A kubeconfig for the runner

The runner user needs a kubeconfig of its own, so it never uses `sudo`:

```bash
mkdir -p ~/.kube
sudo cp /etc/rancher/k3s/k3s.yaml ~/.kube/config
sudo chown "$(id -u):$(id -g)" ~/.kube/config
chmod 600 ~/.kube/config
kubectl get nodes
```

This is the cluster administrator's credential. Keep the VM's user list short, and copy the file again after a k3s upgrade or a certificate rotation.

### The GitHub Actions runner

In the repository, Settings, Actions, Runners, New self-hosted runner, Linux gives the download commands and a token. Use the same user as above, and give the runner the label `kubernetes`:

```bash
mkdir ~/actions-runner && cd ~/actions-runner
# the download and tar commands from the GitHub page
./config.sh --url https://github.com/context2/contextgw --token <TOKEN> --labels kubernetes --unattended
sudo ./svc.sh install "$USER"
sudo ./svc.sh start
```

A runner with only the `self-hosted` label could be given the containerd deploy by mistake. If you also run `deploy-containerd`, put a label of its own on that runner.

### Database

PostgreSQL with the pgvector extension, reachable from the VM, with a user and database for the gateway. The gateway needs `CREATE EXTENSION vector` to have been allowed. Its address goes in the `DB_DSN` secret.

### Repository settings

Add the secrets and variables from the tables under "Deploy with GitHub Actions". With DNS in place, try `ACME_SERVER` set to Let's Encrypt's staging server for the first run, then remove it and deploy again for a real certificate.

### Check before the first run

```bash
kubectl get nodes                       # Ready
kubectl -n kube-system get pods         # traefik running
getent hosts <gateway host>             # the VM's public IP
curl -I http://<gateway host>           # answers from Traefik (a 404 is fine)
```

After a deploy: `kubectl -n contextgw get pods,certificate,ingress`. A certificate that stays not ready is usually DNS or port 80: `kubectl -n contextgw describe certificate` and `kubectl get challenges -A` say which.

Back up the volumes in `/var/lib/rancher/k3s/storage` (the gateway's files and OpenObserve's data), and your database.

## Deploy with GitHub Actions

Actions, `deploy-kubernetes`, then Run workflow with **Use workflow from** set to a release tag such as `v0.9.2`. That release's image is deployed. From a branch it deploys `latest`. The job runs on the runner with the label `kubernetes` and:

1. Checks the cluster has a default StorageClass, and installs Traefik with Helm if the cluster has none. Then it installs cert-manager if it is not there, and waits for it.
2. Renders a copy of `deploy/` with your hosts, email, image tag and values, and applies the issuer.
3. Makes the `contextgw` Secret, and the `ghcr-pull` pull secret when `GHCR_TOKEN` is set.
4. With `ENABLE_OBSERVABILITY` set to `true`: makes OpenObserve's sign-in once and posts it to `GOOGLE_CHAT_WEBHOOK`, then applies `deploy/kubernetes-observability`. Anything else applies `deploy/kubernetes`, scales OpenObserve to zero and removes its address. Its data stays.
5. Applies, waits for the gateway's rollout, waits for the certificate and checks `https://<host>/cx/v1/health`. If the rollout fails, it rolls the gateway back.

| Repository secret | Value |
|---|---|
| `DB_DSN` | PostgreSQL connection string, for a database with the pgvector extension. Required |
| `IDP_CLIENT_ID`, `IDP_CLIENT_SECRET` | Your identity provider's client, if `values.yaml` uses `env:IDP_CLIENT_ID` |
| `BLOB_URL`, `BLOB_ACCESS_KEY`, `BLOB_SECRET_KEY` | A bucket for `/data`, optional |
| `GHCR_TOKEN` | A token that can read the package, if the image is private. Optional |
| `GOOGLE_CHAT_WEBHOOK` | Receives OpenObserve's sign-in when it is made, optional |

| Repository variable | Value |
|---|---|
| `GATEWAY_HOST` | The gateway's host name. Required |
| `ACME_EMAIL` | The email Let's Encrypt uses. Required |
| `ACME_SERVER` | Optional. The default is Let's Encrypt's production server. Use its staging server first |
| `ENABLE_OBSERVABILITY` | `true` runs OpenObserve and sends the gateway's data to it. Anything else stops it |
| `OBSERVABILITY_HOST` | OpenObserve's host name, required when it is on |
| `KUBERNETES_GATEWAY_VALUES` | The text of your `values.yaml`, optional. Without it `deploy/kubernetes/values.yaml` applies |
| `TRAEFIK_CHART_VERSION` | Optional. The Traefik chart version, used only when the workflow has to install Traefik |
| `CERT_MANAGER_VERSION` | Optional, such as `v1.16.2`. Without it the latest release is installed the first time |

Write secrets in `KUBERNETES_GATEWAY_VALUES` as `env:NAME`, since variables are not secret.

## Deploy by hand

Install cert-manager from its releases page, set your email in `deploy/kubernetes/issuer.yaml`, and apply it. Replace the example hosts:

```bash
kubectl apply -f deploy/kubernetes/issuer.yaml
sed -i 's/contextgw\.example\.com/context.your-domain.com/g' deploy/kubernetes/ingress.yaml deploy/kubernetes/values.yaml
sed -i 's/obs\.example\.com/obs.your-domain.com/g' deploy/kubernetes/observability/ingress.yaml
```

Make the secrets, then apply the overlay you want:

```bash
kubectl create namespace contextgw
kubectl -n contextgw create secret generic contextgw \
  --from-literal=DB_DSN='postgresql://contextgw:***@postgres:5432/contextgw' \
  --from-literal=IDP_CLIENT_ID='...' --from-literal=IDP_CLIENT_SECRET='...'
deploy/kubernetes/create-secrets.sh          # OpenObserve's sign-in, printed once; skip without OpenObserve
kubectl apply -k deploy/kubernetes-observability     # or deploy/kubernetes, without OpenObserve
kubectl -n contextgw get certificate          # READY turns True after a minute or two
kubectl -n contextgw rollout status deploy/contextgw --timeout=15m
```

Edit `deploy/kubernetes/values.yaml` first: your spaces and identity provider. See [Configuration](../reference/configuration.md).

## Turn OpenObserve off

Set `ENABLE_OBSERVABILITY` to anything but `true` and run the deploy again. By hand, apply `deploy/kubernetes` and run `kubectl -n contextgw scale statefulset/openobserve --replicas=0`. The volume and the sign-in stay, so turning it on again keeps the data.

## Limits

- One gateway replica: the volume is tied to one node. See [Can I run more than one replica?](../faq.md#can-i-run-more-than-one-replica)
- OpenObserve is limited to 2 GiB of memory. Change `resources` in `deploy/kubernetes/observability/openobserve.yaml` if it is not enough, and pin its image tag.
- Redirecting HTTP to HTTPS is a setting of Traefik, which depends on its version, and is not part of the overlays.
- If a runner on another machine carries the label `self-hosted` alone, the containerd deploy can be picked up by the Kubernetes runner. Give the containerd runner its own label.
