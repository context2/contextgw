FROM node:26-slim AS console
WORKDIR /console
RUN npm install -g pnpm@9.12.3
COPY console/package.json console/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY console ./
RUN pnpm build

FROM python:3.15-slim
WORKDIR /app
COPY pyproject.toml README.md LICENSE ./
COPY src ./src
COPY modules ./modules
# The small models and PDF/Word text ship in the image; Docling runs as its own service (deploy/compose.yaml).
RUN pip install --no-cache-dir ".[onnx,documents,tiktoken]"
# Marketplace modules baked in at build time, for deployments that cannot install at runtime (a read-only root
# filesystem, as in deploy/k8s): --build-arg CX_MODULES="sharepoint,s3" --build-arg MARKETPLACE_URL=https://...
# --build-arg MARKETPLACE_PUBLIC_KEY="$(cat marketplace.pub)". Each is checked as the console checks it.
ARG CX_MODULES=""
ARG MARKETPLACE_URL=""
ARG MARKETPLACE_PUBLIC_KEY=""
RUN for module in $(echo "$CX_MODULES" | tr ',' ' '); do cx module install "$module" || exit 1; done
COPY cx.yaml ./
COPY examples ./examples
COPY --from=console /console/dist ./console/dist
EXPOSE 8080
CMD ["cx", "serve"]
