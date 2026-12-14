---
title: Create your first space
---

A space is a collection of documents with its own read and write grants. This page adds a `support` space in `values.yaml`, then shows the console alternative.

Complete the [Quickstart](quickstart.md) first. Run all commands from the repository root.

## 1. Add a document

```bash
mkdir -p knowledge/support
cat > knowledge/support/refunds.md <<'DOC'
---
title: Refund policy
source_url: https://docs.example.com/support/refunds
---
# Refund policy

## Time limit

Customers can ask for a refund within 30 days of purchase.
DOC
```

Front matter is optional. `title`, `source_url`, `last_updated` and `acl` are read from it.

## 2. Declare the space

Add this entry under `spaces:` in `values.yaml`:

```yaml
spaces:
  support:
    name: Support
    description: Policies for the support team
    read: [group:support]
    write: [group:support]
    path: knowledge/support
```

| Key | Meaning |
|---|---|
| `read` | Who may read: `agent:<name>`, `user:<name>`, `group:<name>`, `role:<name>` or `"*"` |
| `write` | Who may ingest or delete. A writer must also be able to read |
| `path` | A folder to sync, relative to the config file. It picks up `.md`, `.txt`, `.html` and `.csv` files |
| `chunker` | `headings` (default), `whole` or `code` |

To sync GitHub, Confluence or a JSON API instead, see [Connectors](../userguide/connectors.md).

## 3. Restart and search

The server reads `values.yaml` at startup. Stop `cx serve` and start it again. It syncs every space as it starts.

```bash
.venv/bin/cx serve
```

In another terminal:

```bash
TOKEN=$(.venv/bin/cx token support-bot --group support)

curl -s localhost:8080/cx/v1/spaces -H "Authorization: Bearer $TOKEN"

curl -s localhost:8080/cx/v1/search \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"query": "refund time limit", "spaces": ["support"]}'
```

The first call lists `support` and `company` (readable by everyone). The search returns the `refunds` document.

A token without the group gets HTTP 403 with code `forbidden`:

```bash
OTHER=$(.venv/bin/cx token other-bot)
curl -s localhost:8080/cx/v1/search \
  -H "Authorization: Bearer $OTHER" -H 'content-type: application/json' \
  -d '{"query": "refund time limit", "spaces": ["support"]}'
```

## 4. Push a document

Writers can also add documents over the API:

```bash
curl -s localhost:8080/cx/v1/documents \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"space_id": "support", "document_id": "escalation", "title": "Escalation", "content": "# Escalation\n\nPage the support lead for outages."}'
```

The response has status 201 and reports `space_id`, `document_id` and the number of `chunks` written. Ingesting the same `document_id` again replaces it. See [Documents](../userguide/documents.md).

## Alternative: create the space in the console

1. Build and open the console, as in the [Quickstart](quickstart.md).
2. Go to **Spaces** and select **New space**.
3. Enter a name and an ID. The ID uses lowercase letters, digits and hyphens, up to 40 characters.
4. Add at least one **Read** grant, then select **Create space**.
5. From the space, add connectors, upload files on the **Files** tab, or give named people access on the **People** tab.

Console spaces are saved to `.contextgw/spaces.yaml` and apply at once. `values.yaml` is not rewritten. A folder source must be inside the folder that holds `values.yaml`.

:::note
The CLI commands `cx reindex`, `cx versions`, `cx snapshot`, `cx rollback` and `cx resume` read only the config file. For a space created in the console, use the console or the running server's admin API.
:::

## Next steps

- [Spaces](../userguide/spaces.md)
- [Identity and access](../core-concepts/identity-and-access.md)
- [Connect an agent](connect-an-agent.md)
