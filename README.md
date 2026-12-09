<h1 align="center">
  <img src="docs/website/static/img/logo-light.svg?v=3#gh-light-mode-only" width="40" height="40" align="absmiddle" alt="">
  <img src="docs/website/static/img/logo-dark.svg?v=3#gh-dark-mode-only" width="40" height="40" align="absmiddle" alt="">
  Context Gateway
</h1>

<p align="center">Permission-aware context for AI agents, over MCP, REST and A2A.</p>

## Run

```bash
docker run -d --name contextgw -p 8080:8080 \
  -e DB_DSN='postgresql://contextgw:***@pg.example.com:5432/contextgw?sslmode=require' \
  -e QDRANT_URL=https://qdrant.example.com:6333 \
  -e QDRANT_API_KEY=*** \
  -e BLOB_URL=https://<account-id>.r2.cloudflarestorage.com/<bucket> \
  -e BLOB_ACCESS_KEY=*** \
  -e BLOB_SECRET_KEY=*** \
  ghcr.io/context2/contextgw:latest
```

The first start downloads the default models into `/data`, so the port answers after a minute or two. Then open
`http://localhost:8080/console` and sign in with a token:

```bash
docker exec contextgw cx token me --group admins
```

Uploads, settings, the audit log and modules installed from the console are kept in the bucket under `contextgw/`.
Without `BLOB_*`, mount a volume instead: `-v data:/data`.

Or locally, with PostgreSQL and Qdrant included:

```bash
docker compose -f deploy/compose.yaml --profile local up -d
docker compose -f deploy/compose.yaml exec provider cx token me --group admins
```

Open `http://localhost:8080/console` and paste the token.

## Docs

[contextgw.cxt2.xyz/docs](https://contextgw.cxt2.xyz/docs)

## License

Apache 2.0
