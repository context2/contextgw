---
title: Storage
---

The store is PostgreSQL with the pgvector extension. It is external and required.

| Holds | Where |
|---|---|
| Content rows, grants, the version registry, memories | Tables in PostgreSQL |
| Keyword search | A `tsvector` column and a GIN index |
| The vectors | An `embedding` column of pgvector's `vector` type, with an HNSW cosine index |

The database needs the pgvector extension. Neon, Supabase, Amazon RDS and Aurora, Google Cloud SQL, Azure Database for PostgreSQL and the `pgvector/pgvector` image all have it. The gateway runs `CREATE EXTENSION vector` on first start when the role may; otherwise run it once yourself as a user who may. The PostgreSQL driver (`psycopg`) is part of the base install, and the gateway needs no client package for pgvector.

## Configure

Set the connection in the environment:

```bash
DB_DSN=postgresql://contextgw:***@pg.example.com:5432/contextgw
```

The `storage` keys in `values.yaml` are optional:

```yaml
storage:
  audit: .contextgw/audit.jsonl
```

`DB_DSN` takes precedence over `values.yaml`. If it is missing, the gateway exits at startup:

```text
set DB_DSN: the store needs PostgreSQL with pgvector
```

Without pgvector in the database, startup stops with a message that says how to install it. The Qdrant settings `storage.qdrant_url`, `qdrant_api_key` and `qdrant_collection` are gone, and a `values.yaml` that still sets them stops startup. The `QDRANT_*` environment variables are ignored.

The gateway creates its tables. The role needs permission to create them.

| Table | Holds |
|---|---|
| `CONTENT` | One row per chunk of content. Memories are rows in the reserved `_memory` space |
| `MEMBERS` | Which space, or version of a space, holds each row |
| `ACCESS` | Who may read each row, one grant per row |
| `TOKENS` | Issued tokens, only with `identity.token_registry: postgres` |
| `USERS`, `CONSOLE_LINKS` | People and console links, only with `identity.token_registry: postgres` |
| `INTELLIGENCE_DECISIONS` | Every [intelligence](intelligence.md) decision: ids, scores and outcomes, never the content asked about |
| `INTELLIGENCE_POLICIES`, `INTELLIGENCE_REVIEWS`, `INTELLIGENCE_FINGERPRINTS`, `INTELLIGENCE_RETRIEVALS` | Policy versions, the review queue, document fingerprints and retrieval counts |

| `TENANCY_ORGS`, `TENANCY_USAGE`, `TENANCY_CONTROL` | [Organizations](organizations.md) made in the console or by a control plane, daily usage counts per organization (counts only), and the control plane connection |

Table and column names are upper case, for example `CONTENT.DOCUMENT_ID`, so quote them in SQL: `SELECT "DOCUMENT_ID" FROM "CONTENT"`. Without PostgreSQL (the in-process store) the intelligence data lives in files beside the audit log.

The names are short and common, so keep the gateway in a schema of its own when the database is shared: add `?options=-csearch_path%3Dcontextgw` to `DB_DSN` after creating the schema. If the database already has a table with one of these names that is not the gateway's, startup stops with an error instead of using it. Tables made by earlier versions as `cx_*`, `contextgw_*` or in lower case (up to 0.9.3) are renamed on the first start, with their rows, columns and indexes. Stop the old replicas before starting the new version, since an old replica looks for the old names.

## How vectors are stored

- The `embedding` column is on the `content` row, so a vector is written, replaced and deleted with its row in one PostgreSQL transaction. A failed vector write rolls the rows back.
- Semantic search orders the rows the caller may read by cosine distance, in one query, with the same space and grant filters as every other read. The HNSW index runs in iterative scan mode (`hnsw.iterative_scan`), so a caller who may read a small share of the rows still gets a full set of results.
- pgvector indexes vectors of up to 2,000 dimensions. A larger embedder works too, but it is searched exactly, without an index.
- A new space version shares its content rows, so it shares their vectors as well.

Keyword search takes the top 1,000 candidates by `ts_rank` before BM25. BM25 and rank fusion run in one place, and the store passes the isolation tests in `tests/test_services/test_stores.py`.

## Vector size

The column is created on first start with the embedder's dimensions. If it holds a different size than the embedder, startup fails with an error, unless the console is enabled. With the console enabled, the vectors are dropped and every chunk is embedded again from its text on the next sync.

## Moving from Qdrant

Qdrant held the vectors in versions before 0.8. After the upgrade, the gateway adds the `embedding` column and embeds every row that has none, in batches, at the start of each sync. Search is keyword-only for a row until it has its vector, so the first sync of a large store takes as long as embedding everything. Several replicas share the work. `cx store check` counts the rows that have no vector yet, and `cx store check --repair` embeds them. Once it passes, stop and delete Qdrant.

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

The data directory holds files only, so a blob storage CSI volume (Azure Blob, S3 Mountpoint, GCS FUSE) works on Kubernetes. Back it up. Pushed documents and memories exist only in PostgreSQL, so back itose up too.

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
