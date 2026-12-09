FROM node:26-slim AS console
WORKDIR /console
RUN npm install -g pnpm@9.12.3
COPY console/package.json console/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY console ./
RUN pnpm build

FROM valkey/valkey:8.1 AS valkey
FROM nats:2.11 AS nats
FROM openpolicyagent/opa:1.23.0-static AS opa
FROM otel/opentelemetry-collector:0.166.0 AS otel

FROM python:3.14-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends tini && rm -rf /var/lib/apt/lists/*
COPY --from=valkey /usr/local/bin/valkey-server /usr/local/bin/
COPY --from=nats /nats-server /usr/local/bin/
COPY --from=opa /opa /usr/local/bin/
COPY --from=otel /otelcol /usr/local/bin/
COPY pyproject.toml README.md LICENSE ./
COPY src ./src
COPY modules ./modules
RUN pip install --no-cache-dir ".[onnx,documents,tiktoken,nats]"
# Marketplace modules baked in at build time: --build-arg CX_MODULES="sharepoint,s3" --build-arg MARKETPLACE_URL=https://...
# --build-arg MARKETPLACE_PUBLIC_KEY="$(cat marketplace.pub)". Modules installed from the console go to /data instead.
ARG CX_MODULES=""
ARG MARKETPLACE_URL=""
ARG MARKETPLACE_PUBLIC_KEY=""
RUN for module in $(echo "$CX_MODULES" | tr ',' ' '); do cx module install "$module" || exit 1; done
COPY cx.yaml ./
COPY examples ./examples
COPY deploy/opa /etc/contextgw/opa
COPY deploy/image /etc/contextgw
COPY --from=console /console/dist ./console/dist
RUN useradd --uid 10001 --user-group --no-create-home --home-dir /tmp contextgw && mkdir /data && chown contextgw:contextgw /data
ENV DATA_DIR=/data \
    HOME=/tmp \
    HF_HOME=/data/cache/huggingface \
    TIKTOKEN_CACHE_DIR=/data/cache/tiktoken \
    PYTHONUSERBASE=/data/python \
    PIP_USER=1 \
    PIP_NO_CACHE_DIR=1 \
    VALKEY_URL=valkey://127.0.0.1:6379 \
    NATS_URL=nats://127.0.0.1:4222 \
    OPA_URL=http://127.0.0.1:8181/v1/data/cx/allow
USER 10001
VOLUME /data
EXPOSE 8080
ENTRYPOINT ["tini", "-g", "--", "/etc/contextgw/entrypoint.sh"]
CMD ["serve"]
