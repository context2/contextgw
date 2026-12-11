---
title: Tables
---

CSV files in a space's `path` folder become read-only SQL tables, under the same access rules as their documents. They are also searchable as text, in row groups.

:::note
CSV files under a space's `path`, and CSVs pushed with `ingest` and `content_type: text/csv`, become SQL tables. Pushing the document again replaces its table, and deleting it drops the table. CSV files that arrive through `connectors` or uploads are searchable but have no table.
:::

## List tables

```bash
curl -s localhost:8080/cx/v1/tables -H "Authorization: Bearer $TOKEN"
```

Each table has `table`, `space_id`, `document_id` and `columns` (name and an example value). The name is the space and document id joined by `__`, with other characters replaced by `_`, in lowercase. For example, `release-log.csv` in `engineering` is `engineering__release_log`.

## Query with SQL

```bash
curl -s localhost:8080/cx/v1/tables/query -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{
    "sql": "SELECT service, COUNT(*) AS releases FROM engineering__release_log GROUP BY service",
    "max_rows": 50
  }'
```

The answer has `columns`, `rows`, `truncated`, `sources` (the tables the query names) and `flags`.

Rules:

- One SQLite `SELECT` statement. Anything else is refused.
- A query running longer than 2 seconds is aborted.
- `max_rows` is 1 to 1000, default 200.
- Values that look numeric are loaded as numbers. Rows whose length differs from the header are skipped.
- Guardrails run on every string in the rows.
- Only tables whose document you may read exist in the query's database.

Tables are read from the files on disk at query time. [Version rollback](versions.md) does not change their contents.

## Ask in words

`ask_table` writes the SQL with the model at `llm.upstream`, then runs it read-only. It is REST only.

```yaml
llm:
  upstream: https://api.openai.com/v1
  api_key: env:OPENAI_API_KEY
  model: gpt-4o-mini
```

```bash
curl -s localhost:8080/cx/v1/tables/ask -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' \
  -d '{"question": "How many payments releases failed?", "spaces": ["engineering"]}'
```

The answer includes the generated `sql` with the rows. The prompt holds only the names and columns of tables you may read, plus your question.

MCP offers `list_tables` and `query_table`. The console's Tables page queries tables as the signed-in principal.
