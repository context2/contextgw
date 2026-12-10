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

To use your own `values.yaml`, mount it over the image's file:

```bash
docker run -d --name contextgw -p 8080:8080 \
  -e DB_DSN=... -e QDRANT_URL=... -e QDRANT_API_KEY=... \
  -v "$PWD/values.yaml:/app/values.yaml:ro" \
  ghcr.io/context2/contextgw:latest
```

Or mount it elsewhere and set `GATEWAY_VALUES`, for example `-v "$PWD/values.yaml:/config/values.yaml:ro" -e GATEWAY_VALUES=/config/values.yaml`.
Relative paths that do not exist beside the file are found in `/app`. Keys you leave out take their
[defaults](https://contextgw.cxt2.xyz/docs/reference/configuration).

Or locally, with PostgreSQL and Qdrant included:

```bash
docker compose -f deploy/compose.yaml --profile local up -d
docker compose -f deploy/compose.yaml exec provider cx token me --group admins
```

Open `http://localhost:8080/console` and paste the token.

## Docs

[contextgw.cxt2.xyz/docs](https://contextgw.cxt2.xyz/docs)

To take tokens from your identity provider (Asgardeo, Keycloak, Entra ID, Okta, Auth0 or any OpenID Connect
provider) instead of the built-in key set, see [IDENTITY.md](IDENTITY.md).

## License

Apache 2.0
