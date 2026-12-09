---
title: Install on Kubernetes
---

The spec in `deploy/k8s` is applied with Kustomize through `kubectl`.

:::caution
This spec has not been proven on a real cluster. Treat it as a starting point and test it before you rely on it.
:::

## Layout

All resources are in namespace `contextgw`. One Deployment, `contextgw`, runs one container: the [image](overview.md#the-image) with the gateway, Valkey (result cache and rate counters), NATS (events) and Open Policy Agent, the last three on `127.0.0.1` only.

| Needs | How |
|---|---|
| PostgreSQL | `DB_DSN` in the `cx` Secret |
| Qdrant | `QDRANT_URL` and `QDRANT_API_KEY` in the `cx` Secret |
| Files | ReadWriteMany PVC `data` on `/data`: uploads, the audit log, console settings, installed modules, model caches |

The Secret reaches the container through `envFrom`. `/data` holds no database, so a blob storage CSI volume (Azure Blob, S3 Mountpoint, GCS FUSE) works. Set the PVC's `storageClassName` to it. The root filesystem is read-only and the container runs as non-root; the gateway writes only to `/data` and `/tmp`.

## Requirements

- `kubectl`
- A cluster with a ReadWriteMany StorageClass, such as a blob storage CSI class
- PostgreSQL and Qdrant reachable from the cluster
- Outbound HTTPS from the pod, to download the ONNX models from Hugging Face on first start

Run every command from the repository root.

## 1. Set the Secret

Edit the Secret in `deploy/k8s/provider.yaml`, or create it yourself and delete it from the file:

```bash
kubectl -n contextgw create secret generic contextgw \
  --from-literal=DB_DSN=postgresql://contextgw:***@pg.example.com:5432/contextgw \
  --from-literal=QDRANT_URL=https://qdrant.example.com:6333 --from-literal=QDRANT_API_KEY=***
```

## 2. Deploy

```bash
kubectl apply -k deploy/k8s
kubectl -n contextgw rollout status deploy/contextgw --timeout=15m
```

The Deployment uses `ghcr.io/context2/contextgw`. The startup probe allows up to 10 minutes for the first model download into `/data`. Liveness checks `/cx/v1/health/live`; readiness checks `/cx/v1/health/ready`, so a pod that cannot reach PostgreSQL or Qdrant leaves the Service without being restarted.

To use an image you built, push it to your registry and add an `images:` entry to `deploy/k8s/kustomization.yaml`:

```bash
docker build -t contextgw:local .
# with connector modules baked in, for example:
# docker build -t contextgw:local --build-arg CX_MODULES=sharepoint,s3 --build-arg MARKETPLACE_URL=https://modules.example.com \
#   --build-arg MARKETPLACE_PUBLIC_KEY="$(cat marketplace.pub)" .
```

## 3. Check it

In one terminal:

```bash
kubectl -n contextgw port-forward svc/contextgw 8080:8080
```

In another:

```bash
curl -s localhost:8080/cx/v1/health
```

The result contains `"status":"ok"`, with `postgres` and `qdrant` both `ok`.

## 4. Get tokens

An agent token that can read the sample `engineering` space:

```bash
TOKEN=$(kubectl -n contextgw exec deploy/contextgw -- cx token dev-assistant --group engineering)

curl -s localhost:8080/cx/v1/search \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"query": "how do I roll back a deployment?"}'
```

An admin token for the admin API:

```bash
ADMIN=$(kubectl -n contextgw exec deploy/contextgw -- cx token console-admin --group admins --ttl 3600)
curl -s localhost:8080/cx/v1/admin/status -H "Authorization: Bearer $ADMIN"
```

The group must match `admin:` in `cx.yaml`.

## Replicas

The database no longer limits the gateway to one replica, but Valkey and NATS are per pod: with more replicas, each keeps its own result cache and rate counters. To share them, point `VALKEY_URL` and `NATS_URL` at external instances.

## Logs and traces

```bash
kubectl -n contextgw logs deploy/contextgw
```

Recent traces are on the console's Traces page; each pod shows the requests it handled. Set `OTLP_ENDPOINT` on the Deployment and the collector inside the image forwards traces to your backend.

## Change the policy

The image carries `deploy/opa/cx.rego` and `deploy/opa/data.json` at `/etc/contextgw/opa`. To change them, edit and rebuild the image, or mount your own over `/etc/contextgw/opa`.

## Before production

- **Identity.** The image's `cx.yaml` uses the local development key set, kept on `/data`. Anyone who can exec into the pod can mint tokens. Point `identity` at your identity provider: put your own `cx.yaml` in a ConfigMap, mount it outside `/app`, set `GATEWAY_CONFIG` to it and make its relative paths absolute.
- **Modules.** Modules installed from the console go to `/data/python`, so they work with the read-only root filesystem and survive restarts. You can also bake modules into the image with `CX_MODULES`; see [Bake modules into an image](./optional-modules.md#bake-modules-into-an-image).
- **Network.** Restrict access to PostgreSQL and Qdrant to the gateway.

## Remove

:::danger
This deletes the namespace, including the `data` volume. PostgreSQL and Qdrant are not touched.
:::

```bash
kubectl delete -k deploy/k8s
```
