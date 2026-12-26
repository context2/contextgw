FROM node:26-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS console
WORKDIR /console
RUN npm install -g pnpm@9.12.3
COPY console/package.json console/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY console ./
RUN pnpm build

# Every marketplace module, built and locked once on the build machine, so the image installs modules by itself.
FROM --platform=$BUILDPLATFORM python:3.14-slim@sha256:f184ac0582d6fbb935f7398493e0e2dc0a378afb0ee0ce9fe9cf42529e419f76 AS modules
WORKDIR /src
RUN pip install --no-cache-dir httpx
COPY pyproject.toml ./
COPY modules ./modules
COPY scripts/modules.py ./scripts/
RUN python scripts/modules.py bundle /marketplace

FROM valkey/valkey:9.2@sha256:1789cb9924bde095461d6d1f4543deefa5929aaff7808a86f4b8f0f275a60b91 AS valkey
FROM nats:2.15.4@sha256:a12897667ebef56d372cf2d3cc18bdea3491c1af362e641e28668f71e83fe23d AS nats
FROM openpolicyagent/opa:1.23.3-static@sha256:897ef5d4b6620fdefbf24cc2bcb82d1fddc66d0f89235f4ca723710b722323a2 AS opa
FROM otel/opentelemetry-collector:0.167.0@sha256:5aa3a4501ec3748a48ec7bc1558ce8803d8250f3f859cd8fbc789f3f771dac83 AS otel

FROM python:3.14-slim@sha256:f184ac0582d6fbb935f7398493e0e2dc0a378afb0ee0ce9fe9cf42529e419f76
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends tini && rm -rf /var/lib/apt/lists/*
COPY --from=valkey /usr/local/bin/valkey-server /usr/local/bin/
COPY --from=nats /nats-server /usr/local/bin/
COPY --from=opa /opa /usr/local/bin/
COPY --from=otel /otelcol /usr/local/bin/
COPY pyproject.toml README.md LICENSE ./
COPY src ./src
COPY modules ./modules
RUN pip install --no-cache-dir ".[onnx,documents,tiktoken,nats,metrics]"
# Default models and token encoding ship in the image (60 MB, pinned, checksummed); others still go to /data/cache
RUN --mount=type=bind,source=scripts/bake_models.py,target=/tmp/bake_models.py python /tmp/bake_models.py /opt/models
# Nothing here builds packages, so setuptools goes, and so does pip's bundled SBOM, which scanners read as an installed setuptools 70.3.0
RUN pip uninstall -y setuptools pkg_resources 2>/dev/null; find /usr/local/lib -name 'bom.cdx.json' -delete
COPY --from=modules /marketplace /usr/local/share/contextgw/marketplace
# Modules installed at build time: --build-arg CONTEXTGW_MODULES="sharepoint,s3". Those installed from the console go to /data.
ARG CONTEXTGW_MODULES=""
RUN for module in $(echo "$CONTEXTGW_MODULES" | tr ',' ' '); do cx module install "$module" || exit 1; done
COPY values.yaml ./
COPY examples ./examples
COPY deploy/opa /etc/contextgw/opa
COPY deploy/image /etc/contextgw
COPY --from=console /console/dist ./console/dist
RUN useradd --uid 10001 --user-group --no-create-home --home-dir /tmp contextgw && mkdir /data && chown contextgw:contextgw /data
ENV DATA_DIR=/data \
    HOME=/tmp \
    HF_HOME=/data/cache/huggingface \
    MODELS_HUB_CACHE=/opt/models/huggingface \
    TIKTOKEN_CACHE_DIR=/tmp/tiktoken \
    PYTHONUSERBASE=/data/python \
    PIP_USER=1 \
    PIP_NO_CACHE_DIR=1 \
    VALKEY_URL=valkey://127.0.0.1:6379 \
    NATS_URL=nats://127.0.0.1:4222 \
    OPA_URL=http://127.0.0.1:8181/v1/data/contextgw/allow
USER 10001
VOLUME /data
EXPOSE 8080
ENTRYPOINT ["tini", "-g", "--", "/etc/contextgw/entrypoint.sh"]
CMD ["serve"]
