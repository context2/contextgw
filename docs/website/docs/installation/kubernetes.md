---
title: Install on Kubernetes
---

The spec in `deploy/k8s` is applied with Kustomize through `kubectl`.

:::caution
This spec has not been proven on a real cluster. Treat it as a starting point and test it before you rely on it. The container image also has no web console build, so `/console` is not served.
:::

## Layout

All resources are in namespace `cx-system`.

| Workload | Containers | Service | State |
|---|---|---|---|
| `cx` | `provider`, `opa`, `otel-collector` | `cx:8080` | PVC `state` (5Gi) on `/app/.cx` |
| `valkey` | `valkey` | `valkey:6379` | PVC `valkey-data` (1Gi) on `/data` |
| `jaeger` | `jaeger` | `jaeger:16686`, `jaeger:4318` | in memory |

The gateway reaches OPA and the collector on `127.0.0.1`. The default store is SQLite on `state`, so keep `cx` at one replica.

## Requirements

- Docker and `kubectl`
- A cluster with a default StorageClass
- Outbound HTTPS from the pod, to download the ONNX models from Hugging Face on first start

Run every command from the repository root.

## 1. Build the image

```bash
docker build -t cx:local .
# with connector modules baked in, for example:
# docker build -t cx:local --build-arg CX_MODULES=sharepoint,s3 --build-arg MARKETPLACE_URL=https://modules.example.com \
#   --build-arg MARKETPLACE_PUBLIC_KEY="$(cat marketplace.pub)" .
```

Make it visible to the cluster with the command that matches yours:

```bash
kind load docker-image cx:local     # kind
minikube image load cx:local        # minikube
```

For a remote cluster, push the image to your registry and add an `images:` entry to `deploy/k8s/kustomization.yaml`.

## 2. Deploy

```bash
kubectl apply -k deploy/k8s
kubectl -n cx-system rollout status deploy/cx --timeout=15m
```

The startup probe allows up to 10 minutes for the first model download and index.

## 3. Check it

In one terminal:

```bash
kubectl -n cx-system port-forward svc/cx 8080:8080
```

In another:

```bash
curl -s localhost:8080/cx/v1/health
```

The result contains `"status":"ok"`.

## 4. Get tokens

An agent token that can read the sample `engineering` space:

```bash
TOKEN=$(kubectl -n cx-system exec deploy/cx -c provider -- cx token dev-assistant --group engineering)

curl -s localhost:8080/cx/v1/search \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"query": "how do I roll back a deployment?"}'
```

An admin token for the admin API:

```bash
ADMIN=$(kubectl -n cx-system exec deploy/cx -c provider -- cx token console-admin --group admins --ttl 3600)
curl -s localhost:8080/cx/v1/admin/status -H "Authorization: Bearer $ADMIN"
```

The group must match `admin:` in `cx.yaml`.

## Logs and traces

```bash
kubectl -n cx-system logs deploy/cx -c provider
kubectl -n cx-system port-forward svc/jaeger 16686:16686
```

Open `http://localhost:16686`. Traces are held in memory and lost when Jaeger restarts.

## Change the policy or collector config

`deploy/k8s/files/` holds copies of `deploy/opa/cx.rego`, `deploy/opa/data.json` and `deploy/otel/collector.yaml`, because Kustomize rejects files outside `deploy/k8s`. Edit the originals, refresh the copies and apply:

```bash
cp deploy/opa/cx.rego deploy/opa/data.json deploy/otel/collector.yaml deploy/k8s/files/
kubectl apply -k deploy/k8s
```

Check for drift. No output means the copies match.

```bash
for f in opa/cx.rego opa/data.json otel/collector.yaml; do diff "deploy/$f" "deploy/k8s/files/${f#*/}"; done
```

## Before production

- **Identity.** The image's `cx.yaml` uses the local development key set, kept on `state`. Anyone who can exec into the pod can mint tokens. Point `identity` at your identity provider: put your own `cx.yaml` in a ConfigMap, mount it outside `/app`, set `GATEWAY_CONFIG` to it and make its relative paths absolute.
- **Modules.** Installing modules from the console does not work here, because the root filesystem is read-only. Bake the modules your spaces need into the image with `CX_MODULES`; see [Bake modules into an image](./optional-modules.md#bake-modules-into-an-image).
- **Network.** Valkey and Jaeger have no authentication. Restrict access to them with a NetworkPolicy.

## Remove

:::danger
This deletes the namespace, including both volumes and all stored data.
:::

```bash
kubectl delete -k deploy/k8s
```
