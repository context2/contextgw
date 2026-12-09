---
title: Quickstart
---

Run Context Gateway from a source checkout, index the sample knowledge and search it.

## Before you begin

- Python 3.11 or newer
- `git` and `curl`
- Docker, to run PostgreSQL and Qdrant (or your own instances)
- Outbound HTTPS on the first run, to download the small ONNX models and the tokenizer data
- Node.js and pnpm, only if you want the web console

## 1. Install

:::note
The repository opens at release, so this clone command works from then.
:::

```bash
git clone https://github.com/context2/contextgw.git
cd contextgw
python3 -m venv .venv
.venv/bin/pip install -e ".[onnx,documents,tiktoken]"
```

These extras add the small int8 embedding and reranking models, PDF and Word text, and exact token counts. See [Optional modules](../installation/optional-modules.md).

## 2. Start PostgreSQL and Qdrant

The store needs both. For a local try:

```bash
docker run -d -e POSTGRES_USER=contextgw -e POSTGRES_PASSWORD=contextgw -e POSTGRES_DB=contextgw -p 5432:5432 postgres:17
docker run -d -p 6333:6333 qdrant/qdrant:v1.20.3
export DB_DSN=postgresql://contextgw:contextgw@localhost:5432/contextgw
export QDRANT_URL=http://localhost:6333
```

With your own databases, set `DB_DSN` (for example `postgresql://contextgw:***@pg.example.com:5432/contextgw`), `QDRANT_URL` and, if needed, `QDRANT_API_KEY`. Without `DB_DSN` or `QDRANT_URL`, `cx` exits with `set DB_DSN and QDRANT_URL: the store needs PostgreSQL and Qdrant`.

## 3. Index and start the server

The repository's `cx.yaml` defines three spaces: `engineering`, `company` and `finance`. The first two have sample documents under `examples/knowledge/`.

```bash
.venv/bin/cx reindex
.venv/bin/cx serve
```

`reindex` prints `indexed N chunks` and exits. `serve` listens on port 8080 on all interfaces. To listen only locally, run `.venv/bin/cx serve --host 127.0.0.1`.

The first run also creates a development signing key and key set in `.cx/`.

## 4. Check health

Open a second terminal in the same folder.

```bash
curl -s localhost:8080/cx/v1/health
```

Expected result:

```json
{"status":"ok","version":"0.0.6","components":{"store":"postgres+qdrant","postgres":"ok","qdrant":"ok"}}
```

## 5. Get a token and search

```bash
TOKEN=$(.venv/bin/cx token dev-assistant --group engineering)

curl -s localhost:8080/cx/v1/search \
  -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' \
  -d '{"query": "how do I roll back a deployment?", "top_k": 3}'
```

The top result comes from the `service-deployment` document. The response is shortened here, with `...` marking omitted values:

```text
{
  "results": [
    {
      "chunk_id": "c_...",
      "document_id": "service-deployment",
      "space_id": "engineering",
      "content": "Deploying a service > Rollback\n\nIf error rates rise, ...",
      "score": 1.0,
      "metadata": {"title": "Deploying a service", "source_url": "https://docs.example.com/engineering/service-deployment"},
      "highlights": [...],
      "flags": []
    }
  ],
  "usage": {"tokens_returned": ...},
  "request_id": "req_..."
}
```

Without a token the same call returns HTTP 401.

## 6. Optional: open the web console

The repository's `cx.yaml` already sets `console.enabled: true`. You only need to build the UI and restart the server.

```bash
make console
.venv/bin/cx serve
```

In another terminal, print an admin token:

```bash
.venv/bin/cx token console-admin --group admins
```

Open `http://localhost:8080/console` and paste the token. The group must match a grant in `admin:` in `cx.yaml`, which is `group:admins`.

:::note
An admin grant opens the console and the admin API. It does not grant access to spaces. With the sample configuration, a token in group `admins` alone can read only the `company` space.
:::

## Next steps

- [Create your first space](first-space.md)
- [Connect an agent](connect-an-agent.md)
- [Tokens](../administrator/tokens.md)
- The interactive REST API docs at `http://localhost:8080/cx/v1/docs`
