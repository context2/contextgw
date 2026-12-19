---
title: Knowledge spaces
---

A space is a named, isolated collection of knowledge. It has its own readers, writers, sources, chunking and guardrails. Every read is limited to the spaces and documents the caller may see, before anything is ranked.

## Define a space

Spaces are declared in `values.yaml`. The key is the space id.

```yaml
spaces:
  engineering:
    name: Engineering
    description: Service guides, architecture and incident reviews
    read: [group:engineering, agent:dev-assistant]   # who may enter the space
    write: [group:engineering]                       # who may ingest or delete
    path: examples/knowledge/engineering             # a folder source
    chunker: headings                                # headings | whole | code
    connectors: []                                   # further sources
  company:
    name: Company
    read: ["*"]
    path: examples/knowledge/company
```

| Key | Default | Meaning |
|---|---|---|
| `name` | the space id | Display name |
| `description` | empty | Shown to agents by `list_spaces` |
| `read` | nobody | Grants allowed to read |
| `write` | nobody | Grants allowed to ingest and delete. A writer must also be able to read |
| `path` | none | Folder indexed by the files connector. CSV files in it also become [tables](tables.md) |
| `connectors` | none | More sources. See [Connectors](connectors.md) |
| `chunker` | `headings` | How documents are split. See [Documents](documents.md) |
| `guardrails`, `guardrails_off` | none | Guardrails added to or skipped for this space. See [Guardrails](../administrator/guardrails.md) |
| `trust` | `internal` | `internal`, `external` or `public`. Anything but `internal` is guarded harder |
| `audit_retention_days` | gateway's | Days to keep audit lines that touch this space. See [Retention](../administrator/storage.md#retention) |

Relative paths resolve against the folder that holds `values.yaml`.

## Grants

A grant is one of `agent:<name>`, `user:<name>`, `group:<name>`, `role:<name>` or `"*"`. An agent acting for a user must pass both the agent's check and the user's. See [Access policy](../administrator/policy.md).

A document can narrow access further inside its space, through front-matter `acl.read` or the source system's own permissions.

## List your spaces

```bash
curl -s localhost:8080/cx/v1/spaces -H "Authorization: Bearer $TOKEN"
```

Each entry has `space_id`, `name`, `description`, `document_count` and `last_synced`. The count covers only documents you may read. Unknown and forbidden spaces get the same `forbidden` answer, so their existence is never revealed.

## See the knowledge map

`graph` returns what you may read as spaces, then documents, then sections (chunk id and size in tokens), plus entities and links between documents.

```bash
curl -s "localhost:8080/cx/v1/graph?space=engineering" -H "Authorization: Bearer $TOKEN"
```

Repeat `space` for several spaces, or omit it for all. Links to documents you cannot read are omitted.

## Manage spaces in the console

With the [console](../administrator/console.md) enabled, a developer or admin can create and edit spaces and connect any built-in [connector](connectors.md) (or upload files), each with a connection test. Whoever creates a space may write it; deleting a space stays with admins. Add connectors from the space once it exists. A People tab gives a named person reader or editor access without typing grants.

- A new space id is 1 to 40 characters: lowercase letters, digits and `-`, starting with a letter or digit. `_memory` and `_versions` are reserved.
- Changes are saved by the gateway, applied at once and synced in the background. `values.yaml` is never rewritten.
- A space from `values.yaml` can be edited too. The change is saved as an override. Its own sources are kept or disconnected by position, so their credentials never pass through the console.
- `POST /cx/v1/admin/console/spaces/{id}/reset` returns such a space to exactly what `values.yaml` says.
- Disconnecting a source removes the documents it brought in.
- Deleting a space removes its documents. A deleted `values.yaml` space stays deleted across restarts. The Spaces page offers to restore it (`GET /cx/v1/admin/console/spaces-removed` lists them).
- Tokens and auth headers are accepted only as `env:NAME` references. Folders must be inside the folder the gateway runs from.
- Chunk size (`chunk_size`, 200 to 20000 characters) and overlap (`chunk_overlap`, 0 to 5000) are set with the space's chunking.
- `trust` can be set only in `values.yaml`.

| Endpoint | Purpose |
|---|---|
| `POST /cx/v1/admin/console/spaces` | Create a space |
| `GET`, `PUT`, `DELETE /cx/v1/admin/console/spaces/{id}` | Inspect, change or delete one |
| `POST /cx/v1/admin/console/sources/test` | Try a source without saving it |
| `POST /cx/v1/admin/console/sync` | Sync one space (`space_id`) or all; `force` re-indexes unchanged documents |

## Next

- Add content with [connectors](connectors.md) or [ingestion](documents.md#push-a-document).
- Keep history with [versions](versions.md).
