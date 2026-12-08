---
title: Connectors
---

A connector pulls documents from a source system into a space, each with an access list: the source's own permissions where it has them, otherwise the connector's `acl` option, otherwise everyone who can read the space.

| Type | Source | Module |
|---|---|---|
| `files` | A local folder (the `path:` shorthand) | built in |
| `upload` | Files uploaded in the console | built in |
| `github`, `github-issues` | Files, and issues, pull requests and discussions, from a GitHub repository | `github` |
| `confluence` | Pages from a Confluence space | `confluence` |
| `gitlab` | Files from a GitLab project | `gitlab` |
| `jira` | Jira Cloud issues | `jira` |
| `notion` | Pages shared with a Notion integration | `notion` |
| `slack` | Public Slack channels | `slack` |
| `sitemap` | Pages listed in a sitemap | `sitemap` |
| `json` | Any JSON API, mapped with JSONPath | `json-api` |
| `sharepoint` | Files in SharePoint or OneDrive, with their permissions | `sharepoint` |
| `google-drive` | Files in Google Drive, with their permissions | `google-drive` |
| `s3` | Objects in S3, R2, MinIO or Cloud Storage | `s3` |
| `zendesk` | Help Center articles, with their user segments | `zendesk` |
| `servicenow` | Knowledge articles, with their user criteria | `servicenow` |

Only local folders and console uploads are part of cx. Every other connector is a marketplace module: install it from the console's **Marketplace** page, or with pip from your marketplace's index (see [Optional modules](../installation/optional-modules.md#install-update-and-uninstall)), then restart. A space that names a connector whose module is not installed logs which module to install and treats that source as failed, so nothing it indexed before is removed and the space's other sources still sync.

Any importable `package.module:Class` also works. See [Plugins](../developers/plugins.md).

Write secrets as `env:NAME` references. They are read from the environment.

## Files

`path:` on a space indexes `**/*.md`, `**/*.txt`, `**/*.html` and `**/*.csv`. To index other types, such as PDF, Word or source code, add a `files` connector with its own `patterns`:

```yaml
spaces:
  engineering:
    read: [group:engineering]
    path: knowledge/engineering
    connectors:
      - {type: files, path: knowledge/engineering, patterns: ["**/*.pdf", "**/*.docx"]}
```

| Option | Default | Meaning |
|---|---|---|
| `path` | required | Folder |
| `patterns` | md, txt, html, csv | Glob patterns |
| `acl` | everyone in the space | For example `{read: [group:sre]}` |

The document id is the relative path without its extension, so `guide.md` and `guide.pdf` in one space collide. Markdown and text files may carry YAML front-matter:

```markdown
---
title: Security incident review
source_url: https://docs.example.com/engineering/incident
last_updated: "2026-11-03T12:00:00Z"
acl:
  read: [group:security]
entities: {service: [billing], team: sre}
related: [service-deployment]
---
```

A missing folder counts as a failed sync, never as an empty source.

## GitHub

```yaml
connectors:
  - {type: github, repo: acme/platform, path: docs, ref: main, token: env:GITHUB_TOKEN}
```

| Option | Default |
|---|---|
| `repo` | required, `owner/name` |
| `path` | the whole repository |
| `ref` | `main` |
| `token` | none |
| `extensions` | `[.md, .txt, .html]` |
| `acl` | everyone in the space |
| `api`, `raw` | `https://api.github.com`, `https://raw.githubusercontent.com` |

Document ids look like `acme/platform/docs/guide`. GitHub documents carry no `last_updated`, so the `updated_after` filter excludes them and they get no freshness boost.

## Confluence

```yaml
connectors:
  - {type: confluence, base_url: https://acme.atlassian.net/wiki, space_key: ENG,
     user: bot@example.com, token: env:CONFLUENCE_TOKEN}
```

With `user` and `token` the connector uses Basic authentication; with `token` alone, a Bearer token. `page_size` defaults to 50. Page read restrictions become the document's access list (`group:<name>`, `user:<account id or username>`). Pages without restrictions get the connector's `acl`.

## JSON API

```yaml
connectors:
  - type: json
    name: tickets                      # unique per space
    url: https://api.example.com/tickets
    items: "$.data[*]"                 # JSONPath to the records
    fields: {id: key, title: summary, content: body, url: link, updated: modified}
    headers: {Authorization: env:TICKETS_AUTH}
    content_type: text/markdown
```

Defaults: `items` is `$[*]`; each field maps to the key of the same name (`id`, `title`, `content`, `url`, `updated`). The connector makes one request and does not paginate. Give each JSON source in a space its own `name`, because sync tracks deletions per name.

## GitLab, Jira, Notion, Slack and websites

```yaml
connectors:
  - {type: gitlab, project: acme/platform, ref: main, token: env:GITLAB_TOKEN}   # base_url for your own server
  - {type: jira, base_url: https://acme.atlassian.net, project: OPS, user: docs-bot@acme.com, token: env:JIRA_TOKEN}
  - {type: notion, token: env:NOTION_TOKEN}
  - {type: slack, channels: [C0123ABCD], token: env:SLACK_TOKEN, days: 90}
  - {type: sitemap, url: https://docs.acme.com/sitemap.xml, include: /docs/, max_pages: 500}
```

:::warning
These connectors do not copy permissions from the source. Everyone who can read the space can read what they index.
Use `acl: {read: [group:name]}` on a connector to narrow it.
:::

| Connector | Reads | Needs |
|---|---|---|
| `gitlab` | Markdown, text and HTML files of a project | A token with `read_repository` for private projects |
| `jira` | Issue summary, status and description, Jira Cloud only. Issues with a security level are skipped | An account email and API token |
| `notion` | Every page shared with the integration | An internal integration token |
| `slack` | Public channels, one document per channel and day. Private channels are refused | A bot token with `channels:read` and `channels:history`, with the bot in the channel |
| `sitemap` | Pages on the sitemap's own host. More than `max_pages` fails the sync | Nothing |

## Source permissions

`confluence`, `sharepoint`, `google-drive`, `zendesk` and `servicenow` copy who may read each document from the source. A grant is kept only if it can be expressed as a cx grant (`group:<name>`, `user:<id>` or `*`). When none of a document's permissions can be mapped, the document is skipped and a warning is logged. It is never indexed as readable by everyone in the space. Copied permissions are as fresh as the last sync, so use a short `sync_interval` or a [webhook](#re-sync-on-a-webhook) for sources whose sharing changes often.

The space's own grants still apply on top: a caller needs the space grant and one of the document's grants.

## SharePoint and OneDrive

```yaml
connectors:
  - type: sharepoint
    tenant: acme.onmicrosoft.com
    client_id: env:GRAPH_CLIENT_ID
    client_secret: env:GRAPH_CLIENT_SECRET
    site: acme.sharepoint.com:/sites/engineering   # or drive: <drive id>, or user: alice@acme.com
    path: Runbooks                                  # optional folder
    groups: {"Finance Team": finance, "Members": staff}
```

Register an app in Microsoft Entra ID with the `Files.Read.All` and `Sites.Read.All` application permissions, and grant admin consent.

| Option | Default |
|---|---|
| `tenant`, `client_id`, `client_secret` | required, unless `token` is given |
| `drive`, `site`, `user` | exactly one is required |
| `path` | the whole drive |
| `groups` | `{}`. Maps an Entra group object id or display name, or a SharePoint group name, to a cx group name |
| `users` | `email`. `id` uses the Entra object id instead |
| `links` | `false`. With `true`, organisation and anonymous sharing links make a file readable by everyone in the space |
| `extensions` | `[.md, .txt, .html, .htm, .csv, .pdf, .docx]` |

Each file's permissions become its access list. Entra groups that `groups` does not name become `group:<object id>`, which matches the object ids that Entra ID puts in a token's `groups` claim. SharePoint groups (Owners, Members, Visitors and your own) exist only inside the site, so they are kept only when `groups` names them. Without `path`, the drive is listed with one delta query; with `path`, that folder and its subfolders are walked.

## Google Drive

```yaml
connectors:
  - type: google-drive
    folder: 1AbCdEfGhIjK                   # a folder id, or drive: <shared drive id>
    credentials: env:GOOGLE_CREDENTIALS    # the service account key, as JSON
    subject: docs-bot@acme.com             # optional, for domain-wide delegation
    groups: {"eng@acme.com": engineering}
    domains: [acme.com]
```

| Option | Default |
|---|---|
| `folder`, `drive` | exactly one is required. A folder is read with its subfolders |
| `credentials` | a service account key, unless `token` is given |
| `subject` | none. The user a service account with domain-wide delegation acts as |
| `groups` | `{}`. Maps a Google group email to a cx group name; unmapped groups become `group:<email>` |
| `domains` | any domain. Domain-wide sharing counts only for these domains |
| `links` | `false`. With `true`, link sharing makes a file readable by everyone in the space |
| `extensions` | `[.md, .txt, .html, .htm, .csv, .pdf, .docx]` |

Google Docs are exported as HTML, Sheets as CSV (the first sheet) and Slides as text. People become `user:<email>`, so user grants match only when your tokens identify users by email. Sharing with a domain or with anyone counts as everyone in the space only when the file is discoverable (it appears in search), unless `links: true`.

## S3, R2, MinIO and Cloud Storage

```yaml
connectors:
  - type: s3
    bucket: acme-knowledge
    prefix: handbook/
    region: eu-west-1
    access_key: env:S3_ACCESS_KEY
    secret_key: env:S3_SECRET_KEY
    prefixes: {"handbook/finance/": {read: [group:finance]}}
```

| Option | Default |
|---|---|
| `bucket`, `access_key`, `secret_key` | required |
| `prefix` | the whole bucket |
| `region` | `us-east-1`. Use `auto` for R2 |
| `endpoint` | Amazon S3. For other providers, for example `https://<account>.r2.cloudflarestorage.com`, `http://minio:9000` or `https://storage.googleapis.com` with an HMAC key |
| `session_token` | none, for temporary credentials |
| `prefixes` | `{}`. Key prefix to access list; the longest matching prefix wins |
| `acl` | everyone in the space, for keys no prefix matches |
| `extensions` | `[.md, .txt, .html, .csv, .pdf, .docx]` |

Requests are signed with AWS Signature Version 4. With `endpoint` the bucket is addressed by path; without it, by virtual host. Objects have no permissions cx can read, so access comes from `prefixes` and `acl`.

## Zendesk Help Center

```yaml
connectors:
  - type: zendesk
    base_url: https://acme.zendesk.com
    email: docs-bot@acme.com
    token: env:ZENDESK_TOKEN
    segments: {"Agents and admins": [group:support]}
```

Published articles are read; drafts are skipped. An article visible to everyone gets the space's readers. An article limited to user segments gets the grants that `segments` maps them to, by segment id or name, and an article none of whose segments are mapped is skipped. `locale` limits the articles to one language.

## ServiceNow Knowledge

```yaml
connectors:
  - type: servicenow
    base_url: https://acme.service-now.com
    user: docs-bot
    password: env:SERVICENOW_PASSWORD   # or token: for OAuth
    knowledge_base: a7e8f3c2db...       # optional sys_id; every knowledge base by default
    criteria: {"IT staff": group:it, "HR": [group:hr]}
```

Published articles are read. Their "can read" user criteria, or the knowledge base's when the article has none, become grants through `criteria`, by user criteria sys_id or name. An article with no criteria at either level gets the space's readers. An article whose criteria are not mapped, or that has any "cannot read" criteria, is skipped, because cx cannot express a denial. The account needs read access to `kb_knowledge`, `kb_uc_can_read_mtom`, `kb_uc_cannot_read_mtom` and `user_criteria`.

## GitHub issues, pull requests and discussions

```yaml
connectors:
  - {type: github-issues, repo: acme/platform, token: env:GITHUB_TOKEN, include: [issues, pulls, discussions]}
```

| Option | Default |
|---|---|
| `repo` | required, `owner/name` |
| `token` | none. Required for discussions and private repositories |
| `include` | `[issues, pulls]`. Add `discussions` for GitHub Discussions |
| `days` | `365`. Items updated in this many days; `0` reads everything |
| `comments` | `true` |
| `acl` | everyone in the space. Required for a private repository |

Each issue, pull request and discussion is one Markdown document with its comments. A private repository fails the sync unless `acl` is set, because GitHub does not say who outside the organisation may read it. Items that leave the `days` window are removed at the next sync.

## Uploads

Connect an Upload source (`{type: upload}`) to a space in the console. Each such space gets a folder under `console.uploads_dir`, indexed under the source name `upload`.

- Accepted: `.md`, `.markdown`, `.txt`, `.csv`, `.html`, `.htm`, `.pdf`, `.docx`. PDF and Word need the `documents` or `docling` module.
- Up to 20 files per request, 10 MB each. A file with the same name is replaced.
- Manage files with `GET`, `POST` and `DELETE /cx/v1/admin/console/spaces/{id}/files`, and `POST .../folders`.

## Sync

Connectors sync at startup, then every `pipeline.sync_interval` seconds (`0` disables). `cx reindex` syncs once and exits.

- Sync is incremental: unchanged documents are skipped, and deleted ones are removed.
- Deletions apply only when every connector with that source name succeeded.
- With [versioning](versions.md), a new version goes live only when every connector of the space succeeded.
- A file that cannot be parsed keeps its last indexed copy.
- Changing the `acl` option of a `github` or `files` connector does not change document hashes. Force a re-index afterwards.

```bash
curl -s -X POST "localhost:8080/cx/v1/admin/sync?force=true" -H "Authorization: Bearer $ADMIN_TOKEN"
```

Failed connectors are logged (with secrets redacted) and listed in [`/cx/v1/admin/status`](../administrator/observability.md).

Connector calls have a 30 second timeout and up to 3 attempts on connection errors, timeouts, 429 and 5xx. A circuit breaker per host fails fast after 5 consecutive failures, for 30 seconds. Outbound calls are filtered by the [egress guard](../administrator/guardrails.md#outbound-calls).

## Re-sync on a webhook

Set a secret, then point the source's webhook at `POST /cx/v1/hooks/{space_id}`:

```yaml
pipeline:
  webhook_secret: env:WEBHOOK_SECRET
```

The signature replaces a bearer token. Requests must be signed in one of two ways:

- [Standard Webhooks](https://www.standardwebhooks.com/): `webhook-id`, `webhook-timestamp` and `webhook-signature`. A `whsec_` secret is base64. Timestamps more than 300 seconds off are refused.
- GitHub: `X-Hub-Signature-256: sha256=<HMAC of the body>`.

An accepted hook answers `202` and syncs that space in the background. A bad signature or unknown space answers `401`.

```bash
BODY='{}'
SIG=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$WEBHOOK_SECRET" | awk '{print $NF}')
curl -s -X POST localhost:8080/cx/v1/hooks/engineering -H "X-Hub-Signature-256: sha256=$SIG" -d "$BODY"
```

## Push changes over NATS

```yaml
events:
  nats: nats://localhost:4222
```

Install the `nats` extra. Publish to `cx.ingest`:

```json
{"op": "upsert", "space_id": "engineering", "document_id": "external-123",
 "content": "# Notes\n...", "acl": {"read": ["group:engineering"]}}
```

`op` is `upsert` (default) or `delete`. Plain JSON and CloudEvents (binary or structured) are accepted. Messages go through the same pipeline as files, under the source name `nats`. A request with a reply subject gets the result back.

:::warning
NATS messages carry no caller token. Anyone allowed to publish to `cx.ingest` can write to any space, so restrict publish rights in NATS.
:::

The connection retries in the background. Search keeps working while NATS is down, and events resume when it returns.
