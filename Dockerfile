FROM python:3.13-slim
WORKDIR /app
COPY pyproject.toml README.md LICENSE ./
COPY src ./src
COPY modules ./modules
# The small models and PDF/Word text ship in the image; Docling runs as its own service (deploy/compose.yaml).
RUN pip install --no-cache-dir ".[onnx,documents,tiktoken]"
COPY cx.yaml ./
COPY examples ./examples
EXPOSE 8080
CMD ["cx", "serve"]
