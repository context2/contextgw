---
title: Documents
---

Every document, whether synced or pushed, goes through one pipeline: parser (by content type), chunker (per space), optional summary and enrichment, embedder, store.

## Parsers

| Content type | Files | Default parser |
|---|---|---|
| `text/markdown` | `.md`, `.markdown` | `markdown`: sections by heading |
| `text/plain`, `text/x-code` | `.txt`, `.py`, `.go`, `.js`, `.ts`, `.java`, `.rs`, `.bal`, `.rb`, `.cs` | `text`: one section |
| `text/html` | `.html`, `.htm` | `html`: converted to Markdown |
| `text/csv` | `.csv` | `csv`: groups of 25 rows with column names |
| `application/pdf` | `.pdf` | `pdf`: text layer, one section per page, first 500 pages (`documents` extra) |
| Word | `.docx` | `docx`: paragraphs and tables, split at heading styles (`documents` extra) |

For layout, tables and OCR, use Docling as its own service, or in process (`docling` extra):

```yaml
pipeline:
  parsers:
    application/pdf: {type: docling-serve, url: "http://docling:5001", ocr: true}
    # application/pdf: docling
```

`docling-serve` options: `url`, `path` (`/v1/convert/file`), `ocr` (`false`), `tables` (`true`), `timeout` (300 seconds) and `api_key` (for example `env:DOCLING_SERVE_API_KEY`). The bundled Compose file starts it with `docker compose -f deploy/compose.yaml --profile docling up`. A scanned PDF has no text layer, so only OCR can read it.

Documents with no matching parser are skipped with a warning.

## Chunkers

Set per space.

| Chunker | Unit | `max_chars` | `overlap` | Use for |
|---|---|---|---|---|
| `headings` (default) | one section per heading | 1600 | 200 | docs, wikis, runbooks |
| `whole` | the whole document | 8000 | 400 | tickets, threads |
| `code` | one per top-level definition | 2400 | 0 | source code |

```yaml
spaces:
  tickets:
    read: [group:support]
    chunker: {type: whole, max_chars: 6000, overlap: 300}
```

Long units split at paragraph, then sentence, then word boundaries. Chunk ids are stable per space, document and position.

## Enrichment

| Setting | Default | Options | Effect |
|---|---|---|---|
| `pipeline.contextualizer` | `lead` | `none`, `llm` | Indexes and embeds each chunk with its document's title and opening lines |
| `pipeline.extractor` | `links` | `llm` | Collects front-matter `entities` and `related`, Markdown and `[[wiki]]` links; `llm` also finds entities |
| `pipeline.summarizer` | off | `llm` | Adds a summary chunk to documents over `min_chars` (4000) |
| `pipeline.analyzer` | `english` | `simple`, `snowball:<language>` | Keyword terms. CJK text is split into character bigrams |

The `llm` options need `llm.upstream`. `snowball` needs the `multilingual` extra.

A sync re-indexes a document when its content, the chunker, the embedding model, the analyzer, contextualizer, extractor, summarizer or parser settings change.

## Push a document

You need `write` access to the space.

```bash
curl -s localhost:8080/cx/v1/documents -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{
    "space_id": "engineering",
    "document_id": "incident-2026-11-02",
    "title": "Incident review 2026-11-02",
    "content": "# Summary\nThe deploy failed because ...",
    "content_type": "text/markdown",
    "acl": {"read": ["group:engineering"]},
    "metadata": {"entities": ["service:payments"]}
  }'
```

| Field | Required | Notes |
|---|---|---|
| `space_id`, `document_id`, `content` | yes | Pushing the same id again replaces the document |
| `title` | no | Defaults to the id |
| `content_type` | no | `text/markdown` (default), `text/plain`, `text/csv` (rows with their column names) or `text/html` |
| `acl.read` | no | Default `["*"]`: everyone who can read the space |
| `metadata` | no | `source` and `source_url` are always set by the gateway |

The answer is `201` with the number of `chunks` written; `0` means nothing changed. Pushed documents get `source: push` and `source_url: cx://<space>/<document>`.

## Fetch a document

```bash
curl -s "localhost:8080/cx/v1/documents/incident-2026-11-02?section=Summary&token_budget=2000" \
  -H "Authorization: Bearer $TOKEN"
```

`section` matches a heading, ignoring case. An unreadable document answers `not_found`. If the same id exists in several readable spaces, one of them is served.

:::note
The REST path takes a single segment. For ids that contain `/` (files in subfolders, GitHub documents), use the MCP `fetch_document` tool or [resource](mcp.md).
:::

## Delete a document

```bash
curl -s -X DELETE localhost:8080/cx/v1/documents/incident-2026-11-02 -H "Authorization: Bearer $TOKEN"
```

A document that comes from a connector returns on the next sync, so remove it at the source. In the console, admins can read any document and each of its chunks (after guardrails, audited) with `GET /cx/v1/admin/console/spaces/{id}/documents/{document_id}`, and remove uploaded or pushed ones with `DELETE`. An uploaded file can be downloaded as it was uploaded with `GET /cx/v1/admin/console/spaces/{id}/files/download?path=...`; that is admin-only and audited, and the file is not redacted, since it is the admin's own upload.

## Quarantine at ingest

With `pipeline.ingest_on_flag: quarantine`, chunks flagged as prompt injection are never indexed. The default is `index`. See [Guardrails](../administrator/guardrails.md).
