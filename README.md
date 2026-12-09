<h1 align="center">
  <img src="docs/website/static/img/logo-light.svg?v=3#gh-light-mode-only" width="40" height="40" align="absmiddle" alt="">
  <img src="docs/website/static/img/logo-dark.svg?v=3#gh-dark-mode-only" width="40" height="40" align="absmiddle" alt="">
  Context Gateway
</h1>

<p align="center">Permission-aware context for AI agents, over MCP, REST and A2A.</p>

## Run

```bash
docker run -p 8080:8080 \
  -e DB_DSN=postgresql://contextgw:***@pg.example.com:5432/contextgw \
  -e QDRANT_URL=https://qdrant.example.com:6333 \
  -v data:/data \
  ghcr.io/context2/contextgw:latest
```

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
