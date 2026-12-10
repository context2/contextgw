# Context Gateway on Kubernetes

Run every command from the repository root.

## Layout

One Deployment, `contextgw`, runs the image with everything it bundles: the gateway, Valkey (result cache and rate counters),
NATS (events) and Open Policy Agent, the last three on `127.0.0.1` only.

| Needs | How |
|---|---|
| PostgreSQL | `DB_DSN` in the `cx` Secret |
| Qdrant | `QDRANT_URL` and `QDRANT_API_KEY` in the `cx` Secret |
| Files | PVC `data` on `/data`: uploads, the audit log, console settings, installed modules, model caches |

`/data` holds no database, so a blob storage CSI volume (Azure Blob, S3 Mountpoint, GCS FUSE) works. Set the PVC's
`storageClassName` to it. The root filesystem is read-only; the gateway writes only to `/data` and `/tmp`.

## Deploy

Edit the Secret in `provider.yaml`, or create it yourself and delete it from the file:

```bash
kubectl -n contextgw create secret generic contextgw \
  --from-literal=DB_DSN=postgresql://contextgw:***@postgres:5432/contextgw \
  --from-literal=QDRANT_URL=http://qdrant:6333 --from-literal=QDRANT_API_KEY=
```

```bash
kubectl apply -k deploy/k8s
kubectl -n contextgw rollout status deploy/contextgw --timeout=15m
```

The first start downloads the ONNX models from Hugging Face into `/data`, so the pod needs outbound HTTPS. To use an
image you built, push it to your registry and add an `images:` entry to `kustomization.yaml`.

## Replicas

The database no longer limits the gateway to one replica, but Valkey and NATS are per pod: with more replicas, each keeps
its own result cache and rate counters. To share them, point `VALKEY_URL` and `NATS_URL` at external instances.

## Use

```bash
kubectl -n contextgw port-forward svc/contextgw 8080:8080
curl -s localhost:8080/cx/v1/health
kubectl -n contextgw logs deploy/contextgw
```

## Admin token

```bash
TOKEN=$(kubectl -n contextgw exec deploy/contextgw -- cx token console-admin --group admins --ttl 3600)
curl -s localhost:8080/cx/v1/search -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"query": "how do I roll back a deployment?"}'
```

The group must match `admin:` in `values.yaml`. See [Tokens](../../docs/website/docs/administrator/tokens.md).

## Policy

The image carries `deploy/opa/contextgw.rego` and `deploy/opa/data.json`. To change them, edit and rebuild the image, or mount
your own over `/etc/contextgw/opa`.
