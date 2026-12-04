# Context Gateway on Kubernetes

Run every command from the repository root.

## Layout

| Workload | Containers | Service | State |
|---|---|---|---|
| `cx` | `provider`, `opa`, `otel-collector` | `cx:8080` | PVC `state` on `/app/.cx` |
| `valkey` | `valkey` | `valkey:6379` | PVC `valkey-data` on `/data` |
| `jaeger` | `jaeger` | `jaeger:16686`, `jaeger:4318` | in memory |

The gateway reaches OPA and the collector on `127.0.0.1`. The default store is SQLite on `state`, so keep `cx` at
one replica. Valkey is separate so that its counters can be shared when the gateway moves to a shared store.

## Deploy

Build the image, then make it visible to the cluster with the line that matches yours:

```bash
docker build -t cx:local .
kind load docker-image cx:local        # kind
minikube image load cx:local           # minikube
```

For a remote cluster, push the image to your registry and add an `images:` entry to `kustomization.yaml`.

```bash
kubectl apply -k deploy/k8s
kubectl -n cx-system rollout status deploy/cx --timeout=15m
```

The first start downloads the ONNX models from Hugging Face into `state`, so the pod needs outbound HTTPS.
The cluster also needs a default StorageClass.

## Use

```bash
kubectl -n cx-system port-forward svc/cx 8080:8080
curl -s localhost:8080/cx/v1/health
kubectl -n cx-system port-forward svc/jaeger 16686:16686      # trace UI
kubectl -n cx-system logs deploy/cx -c provider
```

## Admin token

```bash
TOKEN=$(kubectl -n cx-system exec deploy/cx -c provider -- cx token console-admin --group admins --ttl 3600)
curl -s localhost:8080/cx/v1/search -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"query": "how do I roll back a deployment?"}'
```

The group must match `admin:` in `cx.yaml`. See [Tokens](../../docs/website/docs/administrator/tokens.md).

## Policy and collector config

`files/` holds copies of `deploy/opa/cx.rego`, `deploy/opa/data.json` and `deploy/otel/collector.yaml`. Kustomize's
default load restrictor rejects files outside `deploy/k8s`, including through symlinks, and `kubectl apply -k` cannot
turn it off. Edit the originals, then refresh the copies and apply:

```bash
cp deploy/opa/cx.rego deploy/opa/data.json deploy/otel/collector.yaml deploy/k8s/files/
kubectl apply -k deploy/k8s
```

To check for drift (no output means the copies match):

```bash
for f in opa/cx.rego opa/data.json otel/collector.yaml; do diff "deploy/$f" "deploy/k8s/files/${f#*/}"; done
```

## Before production

- **Identity:** the image's `cx.yaml` uses the local development key set, kept on `state`. Anyone who can exec into
  the pod can mint tokens. Point `identity` at your identity provider: put your own `cx.yaml` in a ConfigMap, mount it
  outside `/app`, set `GATEWAY_CONFIG` to it, and make its relative paths absolute.
- **Console:** the image does not contain the console build (`console/dist`), so `/console` is not served. Installing
  modules from the console does not work here, because the root filesystem is read-only.
- **Network:** Valkey and Jaeger have no authentication. Restrict access to them with a NetworkPolicy.

## Remove

This deletes the namespace, including both volumes and all stored data.

```bash
kubectl delete -k deploy/k8s
```
