---
title: Storage
---

The store is always PostgreSQL and Qdrant together. Both are external and both are required.

| Service | Holds |
|---|---|
| PostgreSQL | Content rows, grants, the version registry, memories, and keyword search (`tsvector`) |
| Qdrant | The vectors only |

Plain PostgreSQL works. pgvector is not needed, so a managed Postgres without the vector extension is fine. The PostgreSQL driver (`psycopg`) is part of the base install; Qdrant is reached over its REST API, with no client library.

## Configure

Set the connection in the environment:

```bash
DB_DSN=postgresql://contextgw:***@pg.example.com:5432/contextgw
QDRANT_URL=https://qdrant.example.com:6333
QDRANT_API_KEY=***
```

The `storage` keys in `values.yaml` are optional:

```yaml
storage:
  qdrant_collection: contextgw
  audit: .contextgw/audit.jsonl
```

`DB_DSN`, `QDRANT_URL`, `QDRANT_API_KEY` and `QDRANT_COLLECTION` take precedence over `values.yaml`. If `DB_DSN` or `QDRANT_URL` is missing, the gateway exits at startup:

```text
set DB_DSN and QDRANT_URL: the store needs PostgreSQL and Qdrant
```

The gateway creates its tables. The role needs permission to create them.

| Table | Holds |
|---|---|
| `content` | One row per chunk of content. Memories are rows in the reserved `_memory` space |
| `members` | Which space, or version of a space, holds each row |
| `access` | Who may read each row, one grant per row |
| `tokens` | Issued tokens, only with `identity.token_registry: postgres` |

The names are short and common, so keep the gateway in a schema of its own when the database is shared: add `?options=-csearch_path%3Dcontextgw` to `DB_DSN` after creating the schema. If the database already has a table with one of these names that is not the gateway's, startup stops with an error instead of using it. Tables made by earlier versions as `cx_*` or `contextgw_*` are renamed on the first start, with their rows and indexes. Stop the old replicas before starting the new version, since an old replica looks for the old names.

## How the two work together

- Each Qdrant point's id is the Postgres content row id.
- Its payload carries `spaces`, `acl`, `source` and `last_updated`, so access filtering happens inside Qdrant before scoring.
- Vector hits are re-checked against Postgres.
- Qdrant writes happen inside the Postgres transaction. A failed vector write rolls the rows back.

Keyword search takes the top 1,000 candidates by `ts_rank` before BM25. BM25 and rank fusion run in one place, and the store passes the isolation tests in `tests/test_services/test_stores.py`.

## Qdrant collection

The collection (default `contextgw`) is created on first start with the embedder's dimensions. If it exists with a different vector size than the embedder, startup fails with an error. Set `QDRANT_COLLECTION` to a new collection and re-index.

## What lives on disk

Paths under `.contextgw/` in `values.yaml` resolve against `DATA_DIR`, by default `./.contextgw` beside the config file. In the image `DATA_DIR=/data`.

| Path | Content |
|---|---|
| `audit.jsonl` | [Audit log](observability.md) |
| `private.pem`, `jwks.json`, `tokens.json` | [Local development keys and issued tokens](tokens.md) |
| `spaces.yaml` | Spaces and settings saved in the [console](console.md) |
| `uploads/` | Uploaded files |
| `python/` | Modules installed from the console (in the image) |
| `cache/huggingface`, `cache/tiktoken` | Model caches (in the image) |

The data directory holds files only, so a blob storage CSI volume (Azure Blob, S3 Mountpoint, GCS FUSE) works on Kubernetes. Back it up. Pushed documents and memories exist only in PostgreSQL and Qdrant, so back those up too.

## Retention

The gateway keeps audit lines for 7 days and removes older ones. A sweep runs every `retention_interval_hours` (24 by default), first about a minute after start. Set `audit_retention_days: 0` to keep the audit log for ever. Memories are kept until `memory_ttl_days`, which is off by default:

```yaml
storage:
  audit_retention_days: 90  # the default is 7; 0 keeps everything
pipeline:
  memory_ttl_days: 180
spaces:
  contracts:
    audit_retention_days: 2555  # keep these lines longer than the gateway's 90
```

- **Audit log.** Lines older than `audit_retention_days` are removed. A line that touches several spaces is kept as long as the space with the longest retention needs it, and `0` in any of them keeps it for ever. Lines without a space use the gateway's value. A line whose time cannot be read is kept.
- **Memories.** Memories not updated for `memory_ttl_days` are removed for every owner, not only for owners who still read theirs. Pinned memories stay. Cached results already expire on their own, by `cache_ttl`.
- **Shared sessions.** A [shared session](../userguide/mcp.md#shared-sessions) past its own expiry is deleted with its notes on every sweep, whatever the settings.

The audit log is a hash chain, so a sweep chains the lines it keeps again, and `cx audit-verify` passes afterwards. Without `AUDIT_KEY`, anyone who can write the file can do the same, so the chain proves the log is intact, not that nothing was removed. A sweep that removes anything adds a `retention.sweep` line with the counts.

Run a sweep now, or see what the next one would remove:

```bash
cx retention run --dry-run
cx retention run
```

Notes:

- A sweep holds the audit write lock while it rewrites the log, so the first sweep of a very large log pauses audited requests for a moment. Later sweeps are short.
- Each replica keeps its own audit file and sweeps it. Run `cx retention run` on one replica at a time, and not while another process writes the same file.
- The sweep replaces the file, so a data directory on a volume that cannot rename over an existing file (some blob storage mounts) fails with an error in the log, and leaves the audit log as it was.
- Removed lines and memories cannot be recovered. Back up the data directory first if you may need them.

## Re-index and re-embed

```bash
cx reindex                                  # incremental sync, then exit
curl -s -X POST "localhost:8080/cx/v1/admin/sync?force=true" -H "Authorization: Bearer $ADMIN_TOKEN"
```

Changing the embedding model re-embeds synced documents on the next sync. With the console enabled, a restart after the change also re-embeds stored space documents, including pushed ones. Memories keep their old vectors until updated. If the new model has a different vector size, use a new `QDRANT_COLLECTION`.

[Space versions](../userguide/versions.md) share unchanged content, so history costs little.

## Multiple replicas

The store does not limit you to one replica. Share the [rate limit counters](limits.md) and the [result cache](limits.md) through an external Valkey (`VALKEY_URL`); the image's own Valkey is per container. Replicas see each other's version changes within about five seconds. The audit log, console settings and local keys are files in the data directory.

## Custom store

The store is not a plug point. See [Plugins](../developers/plugins.md).
