FROM python:3.13-slim
WORKDIR /app
COPY pyproject.toml README.md ./
COPY cxd ./cxd
RUN pip install --no-cache-dir .
COPY cx.yaml ./
COPY knowledge ./knowledge
EXPOSE 8080
CMD ["cx", "serve"]
