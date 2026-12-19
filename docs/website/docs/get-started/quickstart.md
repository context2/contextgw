---
title: Quickstart
---

Run Context Gateway from a source checkout, index the sample knowledge and search it.

## Before you begin

- Python 3.11 or newer
- `git` and `curl`
- Docker, to run PostgreSQL with pgvector (or your own instances)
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

## 2. Start PostgreSQL with pgvector

The store needs PostgreSQL with the pgvector extension. For a local try:

```bash
docker run -d -e POSTGRES_USER=contextgw -e POSTGRES_PASSWORD=contextgw -e POSTGRES_DB=contextgw -p 5432:5432 pgvector/pgvector:pg17
export DB_DSN=postgresql://contextgw:contextgw@localhost:5432/contextgw
```

With your own databases, set `DB_DSN` (for example `postgresql://contextgw:***@pg.example.com:5432/contextgw`). Without `DB_DSN`, `cx` exits with `set DB_DSN: the store needs PostgreSQL with pgvector`.

## 3. Index and start the server

The repository's `values.yaml` defines three spaces: `engineering`, `company` and `finance`. The first two have sample documents under `examples/knowledge/`.

```bash
.venv/bin/cx reindex
.venv/bin/cx serve
```

`reindex` prints `indexed N chunks` and exits. `serve` listens on port 8080 on all interfaces. To listen only locally, run `.venv/bin/cx serve --host 127.0.0.1`.

The first run also creates the gateway's signing keys in `.contextgw/`.

## 4. Check health

Open a second terminal in the same folder.

```bash
curl -s localhost:8080/cx/v1/health
```

Expected result:

```json
{"status":"ok","version":"0.7.8","components":{"store":"postgres","postgres":"ok", ...}}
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

The console is on by default. You only need to build the UI and restart the server.

```bash
make console
.venv/bin/cx serve
```

In another terminal, print a link that signs you in once (it works for five minutes):

```bash
.venv/bin/cx link
```

For the admin API, `cx token me --role admin` prints an admin token.

People normally sign in with [single sign-on](../administrator/console.md#sign-in). The link is for the first install.

:::note
The role `admin` opens every console page and the admin API. It does not grant access to spaces in search.
:::

## Next steps

- [Create your first space](first-space.md)
- [Connect an agent](connect-an-agent.md)
- [Tokens](../administrator/tokens.md)
- The interactive REST API docs at `http://localhost:8080/cx/v1/docs`
