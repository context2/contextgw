FROM node:26-slim@sha256:d1bc497dd8ceb2b022365a924f667bca16d1cfe64079911ede70f426a8346818 AS console
WORKDIR /console
RUN npm install -g pnpm@9.12.3
COPY console/package.json console/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY console ./
RUN pnpm build

# Every marketplace module, built and locked once on the build machine, so the image installs modules by itself.
FROM --platform=$BUILDPLATFORM python:3.14-slim@sha256:03d49e06b761277805c529646a538515c22d7b1e2240fc62b704b0e027a2ae2e AS modules
WORKDIR /src
RUN pip install --no-cache-dir httpx
COPY pyproject.toml ./
COPY modules ./modules
COPY scripts/modules.py ./scripts/
RUN python scripts/modules.py bundle /marketplace

FROM valkey/valkey:9.2@sha256:1789cb9924bde095461d6d1f4543deefa5929aaff7808a86f4b8f0f275a60b91 AS valkey
FROM nats:2.14.10@sha256:f73ccef1e5e5961462911cfafd59ab8e0532335b60b53bb10dc190571cd5df64 AS nats
FROM openpolicyagent/opa:1.23.2-static@sha256:b80fa434c2b3bc6ebe218cb5d49dc4569eaf9fa2c17f49240345c87e63983de3 AS opa
FROM otel/opentelemetry-collector:0.167.0@sha256:5aa3a4501ec3748a48ec7bc1558ce8803d8250f3f859cd8fbc789f3f771dac83 AS otel

FROM python:3.14-slim@sha256:03d49e06b761277805c529646a538515c22d7b1e2240fc62b704b0e027a2ae2e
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
    TIKTOKEN_CACHE_DIR=/data/cache/tiktoken \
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
