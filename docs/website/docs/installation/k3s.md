---
title: Install on k3s
---

The overlay in `deploy/k3s` runs Context Gateway on a k3s cluster with its built-in Traefik, cert-manager for TLS certificates and OpenObserve for traces, audit events and metrics. It builds on the [Kubernetes spec](kubernetes.md) with Kustomize.

:::caution
This overlay has not been proven on a real cluster. Treat it as a starting point and test it before you rely on it.
:::

## What it adds to the base

| Change | Why |
|---|---|
| ReadWriteOnce volume and `Recreate` updates | k3s's `local-path` class has no ReadWriteMany, so one pod uses the volume at a time |
| Image pinned to a release tag | An update is a change to `newTag` in `deploy/k3s/kustomization.yaml` |
| `values.yaml` in a ConfigMap, passed as `GATEWAY_VALUES` | A change rolls the pod, because the ConfigMap name carries a hash |
| Two Ingresses, for the gateway and OpenObserve, with a `cert-manager.io/cluster-issuer` annotation | Traefik routes the hosts and cert-manager makes the certificates |
| OpenObserve StatefulSet, Service and network policy | The namespace denies ingress by default, so OpenObserve needs its own allow rule |
| A collector configuration mounted into the gateway pod | The collector in the image signs in to OpenObserve and forwards traces, audit events and metrics |
| The `contextgw` Secret removed | You make it with `kubectl`, so a placeholder in git never overwrites it |

## Requirements

- A k3s cluster with Traefik, which k3s installs by default. Nothing else on the node may use ports 80 and 443, such as Caddy.
- DNS `A` records for the gateway's host and for OpenObserve's host, pointing at the node
- PostgreSQL with pgvector reachable from the cluster
- Outbound HTTPS from the pod, to download the ONNX models on first start

Run every command from the repository root.

## 1. cert-manager and the issuer

Install cert-manager from the latest release manifest on its releases page, then wait until its pods run.

```bash
kubectl apply -f https://github.com/cert-manager/cert-manager/releases/download/<version>/cert-manager.yaml
```

Set your email in `deploy/k3s/issuer.yaml`, then apply it. Try the staging server named in the file first, to stay clear of Let's Encrypt rate limits.

```bash
kubectl apply -f deploy/k3s/issuer.yaml
```

## 2. Your hosts and values

Replace the example hosts in the Ingresses, and in `values.yaml` if you use single sign-on:

```bash
sed -i 's/contextgw\.example\.com/context.your-domain.com/g; s/obs\.example\.com/obs.your-domain.com/g' \
  deploy/k3s/ingress.yaml deploy/k3s/values.yaml
```

Edit `deploy/k3s/values.yaml`: your spaces, and your identity provider. A value written `env:NAME` comes from the `contextgw` Secret. See [Configuration](../reference/configuration.md).

## 3. Secrets

```bash
kubectl create namespace contextgw
kubectl -n contextgw create secret generic contextgw \
  --from-literal=DB_DSN='postgresql://contextgw:***@postgres:5432/contextgw' \
  --from-literal=IDP_CLIENT_ID='...' --from-literal=IDP_CLIENT_SECRET='...'
deploy/k3s/create-secrets.sh
```

`create-secrets.sh` makes OpenObserve's root sign-in once, with a random password that it prints, and the copy the gateway uses to send data. An existing Secret is left alone. Keep the password: it is the only place it is shown.

## 4. Deploy

```bash
kubectl apply -k deploy/k3s
kubectl -n contextgw get certificate          # READY turns True after a minute or two
kubectl -n contextgw rollout status deploy/contextgw --timeout=15m
curl -s https://<gateway host>/cx/v1/health
```

Open `https://<OpenObserve host>` and sign in. Traces and audit events arrive once the gateway has handled a request, and metrics once a minute after `metrics.enabled` is on in `values.yaml`.

## Update

Change `newTag` in `deploy/k3s/kustomization.yaml` to the release you want, then run `kubectl apply -k deploy/k3s`.

## Turn OpenObserve off

```bash
kubectl -n contextgw scale statefulset/openobserve --replicas=0
```

The gateway keeps starting its collector against a service with no pod. To stop that too, remove the `OTLP_ENDPOINT` environment variable from `deploy/k3s/gateway.yaml` and apply again. The volume and the sign-in stay, so scaling back up keeps the data.

## Limits

- One gateway replica: the volume is tied to one node. See [Can I run more than one replica?](../faq.md#can-i-run-more-than-one-replica)
- OpenObserve is limited to 2 GiB of memory. Change `resources` in `deploy/k3s/openobserve.yaml` if it is not enough, and pin its image tag.
- Redirecting HTTP to HTTPS is a setting of k3s's Traefik, which depends on its version, and is not part of this overlay.
