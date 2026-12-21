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
  -e BLOB_URL=https://<account-id>.r2.cloudflarestorage.com/<bucket> \
  -e BLOB_ACCESS_KEY=*** \
  -e BLOB_SECRET_KEY=*** \
  ghcr.io/context2/contextgw:latest
```

The first start downloads the default models into `/data`, so the port answers after a minute or two. Then open
`http://localhost:8080/console` and sign in with the link the gateway prints once, or with your single sign-on:

```bash
docker exec contextgw cx link
```

Uploads, settings, the audit log and modules installed from the console are kept in the bucket under `contextgw/`.
Without `BLOB_*`, mount a volume instead: `-v data:/data`.

To use your own `values.yaml`, mount it over the image's file:

```bash
docker run -d --name contextgw -p 8080:8080 \
  -e DB_DSN=... \
  -v "$PWD/values.yaml:/app/values.yaml:ro" \
  ghcr.io/context2/contextgw:latest
```

Or mount it elsewhere and set `GATEWAY_VALUES`, for example `-v "$PWD/values.yaml:/config/values.yaml:ro" -e GATEWAY_VALUES=/config/values.yaml`.
Relative paths that do not exist beside the file are found in `/app`. Keys you leave out take their
[defaults](https://contextgw.cxt2.xyz/docs/reference/configuration).

Or locally, with PostgreSQL and pgvector included:

```bash
docker compose -f deploy/compose.yaml --profile local up -d
docker compose -f deploy/compose.yaml exec provider cx link
```

Open the link it prints (single use, five minutes) to sign in to the console.

## Intelligence (optional)

Off by default. Turn it on to route a query to the right space, suggest a category and metadata for each ingested
document, score the relevance of retrieved passages, and check whether the evidence is enough. A provider only supplies
evidence: access is still decided by tokens, grants and OPA, and every decision is recorded without its content.

```yaml
intelligence:
  enabled: true
  provider: {type: typesafe, api_key: env:TYPESAFE_API_KEY, model: jev-1.16.0}  # or `rules`, which needs no network
```

See [Intelligence](https://contextgw.cxt2.xyz/docs/administrator/intelligence) for the operations, policies and review queue.

## Upgrading to 0.9.4

PostgreSQL tables and columns are now upper case (`CONTENT`, `MEMBERS`, `ACCESS`, `TOKENS`). The first start renames the
lower-case ones of 0.9.3 and earlier with their rows. Stop old replicas first, and quote the names in SQL:
`SELECT "DOCUMENT_ID" FROM "CONTENT"`.

## Docs

[contextgw.cxt2.xyz/docs](https://contextgw.cxt2.xyz/docs)

People sign in with single sign-on (see [SSO.md](SSO.md)); agents use tokens the gateway issues.

## License

Proprietary: all rights reserved by CXT2. See [LICENSE](LICENSE). The CXI specification in `spec/` and `CXI.md` is Apache 2.0.
