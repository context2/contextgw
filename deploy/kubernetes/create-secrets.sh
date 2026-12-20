#!/bin/bash
# Makes OpenObserve's root sign-in and the gateway's copy of it, once: an existing Secret is left alone.
# usage: deploy/kubernetes/create-secrets.sh [email]    The password is printed once, when it is made.
set -euo pipefail

ns=contextgw
email=${1:-root@contextgw.local}
kubectl get ns "$ns" >/dev/null 2>&1 || kubectl create ns "$ns"
if kubectl -n "$ns" get secret openobserve >/dev/null 2>&1; then
  echo "Secret openobserve exists: left alone"
  exit 0
fi
# A password of every class OpenObserve asks for, then random characters
password="Aa1!$(head -c 48 /dev/urandom | base64 | tr -d '=+/\n' | head -c 28)"
kubectl -n "$ns" create secret generic openobserve \
  --from-literal=ZO_ROOT_USER_EMAIL="$email" --from-literal=ZO_ROOT_USER_PASSWORD="$password"
kubectl -n "$ns" create secret generic openobserve-auth \
  --from-literal=OPENOBSERVE_BASIC="$(printf '%s:%s' "$email" "$password" | base64 | tr -d '\n')"
echo "OpenObserve sign-in: $email / $password"
