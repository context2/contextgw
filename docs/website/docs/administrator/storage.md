---
title: Storage
---

| Backend | Use | Install |
|---|---|---|
| `sqlite` (default) | One local file with full-text and vector search; single writer | built in |
| `postgres` | PostgreSQL with pgvector and HNSW | `pip install -e ".[postgres]"` |
| `qdrant` | Qdrant for large vector collections | `pip install -e ".[qdrant]"` |

SQLite and Postgres share one SQLAlchemy Core store. Backends only return candidates the caller may see, and BM25 and rank fusion run in one place, so every backend ranks alike and passes the same isolation tests (`tests/test_services/test_stores.py`).

## SQLite

```yaml
storage:
  backend: sqlite
  db: .cx/cx.db
  audit: .cx/audit.jsonl
```

Run one writer. The Kubernetes manifests keep one replica with the `Recreate` strategy for this reason.

## PostgreSQL

```yaml
storage:
  backend: postgres
  dsn: env:PG_DSN       # postgresql://user:password@host:5432/db
  audit: .cx/audit.jsonl
```

The gateway creates the `vector` extension and its tables, so the role needs permission to, or create the extension beforehand. Each embedding dimension gets its own vector table.

## Qdrant

```yaml
storage:
  backend: qdrant
  url: http://localhost:6333     # or ":memory:" for tests
  collection: cx
```

The collection is created on first start with the embedder's dimensions. If you add an embedder or change dimensions, use a new `collection` and re-index.

## What lives on disk

| Path | Content |
|---|---|
| `.cx/cx.db` | SQLite store |
| `.cx/audit.jsonl` | [Audit log](observability.md), kept locally with every backend |
| `.cx/private.pem`, `.cx/jwks.json`, `.cx/tokens.json` | [Local keys and issued tokens](tokens.md) |
| `.cx/console-spaces.yaml` | Spaces and settings saved in the [console](console.md) |
| `.cx/uploads/` | Uploaded files |

Back up this directory. Pushed documents and memories exist only in the store, so back it up too.

## Re-index and re-embed

```bash
cx reindex                                  # incremental sync, then exit
curl -s -X POST "localhost:8080/cx/v1/admin/sync?force=true" -H "Authorization: Bearer $ADMIN_TOKEN"
```

Changing the embedding model re-embeds synced documents on the next sync. With the console enabled, a restart after the change also re-embeds stored space documents, including pushed ones. Memories keep their old vectors until updated.

[Space versions](../userguide/versions.md) share unchanged content, so history costs little.

## Multiple replicas

Use Postgres or Qdrant, and share [rate limit counters](limits.md) through Valkey. Replicas see each other's version changes within about five seconds. The audit log, console settings and local keys are files on each host.

## Custom backend

`storage.backend` accepts `sqlite`, `postgres` or `qdrant`. See [Plugins](../developers/plugins.md) for the store contract.
