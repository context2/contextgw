FROM node:24-slim AS console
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
COPY cx.yaml ./
COPY examples ./examples
COPY --from=console /console/dist ./console/dist
EXPOSE 8080
CMD ["cx", "serve"]
