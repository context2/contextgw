---
title: Configuration
---

One YAML file, `values.yaml`, declares the spaces and each plug point. This page lists every key.

## Which file is used

1. The file given with `-c` / `--config` or `GATEWAY_VALUES`. The value may instead be the YAML text itself, when it spans several lines or starts with `{`; relative paths in it resolve against the working directory.
2. Otherwise `./values.yaml`, if it exists.
3. Otherwise the built-in defaults.

A configuration that cannot be read stops the gateway with the problem on standard error. `cx check` does the same reading and exits, so a deploy can test a configuration first.

## Value rules

| Rule | Detail |
|---|---|
| Environment references | A value that is exactly `env:NAME` is replaced by the variable `NAME`, at any depth. If it is unset, the value is empty: a setting takes its default, and a plugin option receives no value. A boolean setting given this way is true for `1`, `true`, `yes` or `on` |
| Data directory | Paths starting with `.cx/` resolve against `DATA_DIR`, by default `./.cx` beside the configuration file. In the image `DATA_DIR=/data` |
| Relative paths | Other relative paths resolve against the folder of the configuration file. If nothing exists there but the path exists in the working directory (`/app` in the image), that one is used. This covers `identity.jwks`, `storage.audit`, `pipeline.golden`, `console.path`, `console.spaces_file`, `console.files_root`, `console.uploads_dir`, a space's `path`, a `files` connector's `path`, and a local model folder starting with `.` or `/` |
| Not rewritten | Values containing `://` |
| Service variables | When the file leaves them out, `limits.rate_store` and `limits.cache_store` take `VALKEY_URL`, `events.nats` takes `NATS_URL`, `telemetry.otlp_endpoint` takes `OTLP_ENDPOINT`, and `policy` becomes `{type: opa, url: $OPA_URL}` when `OPA_URL` is set. A value in the file wins. Shown as `$NAME` below |
| Plugin specs | A built-in name, `package.module:Class`, or a mapping with `type` and constructor options. See [Writing plugins](../developers/plugins.md) |
| Omitted or `null` keys | Take the default in the tables below |

:::note
**Default** below means the value used when your file omits the key. The `values.yaml` shipped in the repository sets only
`admin` and `spaces`; everything else takes these defaults.
:::

## Without a configuration file

The built-in defaults are: issuer `contextgw`, audience `cx`, a local key set at `.cx/jwks.json` (created on
first run), `admin: [group:admins]` and no spaces. Everything else takes the defaults below.

## identity

| Key | Default | Meaning |
|---|---|---|
| `issuer` | `contextgw`, or `resource` when set | Expected `iss` claim. Leave it out |
| `audience` | `cx` | Expected `aud` claim. Leave it out |
| `jwks` | `.cx/jwks.json` | The gateway's key set, made on first use. Leave it out |
| `resource` | the request's base URL | Public URL of the gateway, used in RFC 9728 metadata. Set it behind a proxy |
| `sso` | none | People sign in to the console with an OpenID Connect application: `issuer`, `client_id`, `client_secret`, `redirect_uri`, `scopes`, `session_ttl`, `access`, `console_link`, `logout`. See [Web console](../administrator/console.md#sign-in) |
| `token_registry` | `file` | Where tokens issued here are recorded: `file` (`tokens.json` beside the key set) or `postgres` (a `tokens` table every replica shares; tokens in an existing `tokens.json` are imported on first use) |

If the whole block is omitted, the gateway's own issuer, audience and key set are used: nothing needs setting.

:::danger
Anyone who can read the private key can mint any token. Keep it in a secret and out of images.
:::

## storage

| Key | Default | Meaning |
|---|---|---|
| `dsn` | none | PostgreSQL connection string, required |
| `qdrant_url` | none | Qdrant URL, required. Include the scheme |
| `qdrant_api_key` | none | Qdrant API key |
| `qdrant_collection` | `contextgw` | Qdrant collection. Use a new one when the embedder's vector size changes |
| `audit` | `.cx/audit.jsonl` | Audit log, one JSON record per line |

`DB_DSN`, `QDRANT_URL`, `QDRANT_API_KEY` and `QDRANT_COLLECTION` take precedence over these keys. Without a DSN or a Qdrant URL, the gateway exits at startup. See [Storage](../administrator/storage.md).

## limits

| Key | Default | Meaning |
|---|---|---|
| `max_top_k` | `50` | Upper bound on results per request |
| `default_top_k` | `10` | Results when a request sets no `top_k` |
| `rate_per_minute` | `0` | Requests per minute per agent, sliding window; `0` disables |
| `user_rate_per_minute` | `0` | Requests per minute per user across agents; `0` disables |
| `rate_store` | `$VALKEY_URL` | `valkey://` or `redis://` URL that shares counters across replicas; unset keeps them in the process |
| `token_rate_per_minute` | `0` | Requests per minute for each token issued here, sliding window; a token's own limit (`cx token --rate`) wins; `0` disables |
| `tokens_per_day` | `0` | Returned tokens per agent per day; `0` disables |
| `agent_tokens_per_day` | `{}` | Agent name to its own `tokens_per_day`, over the one above; `0` is no limit. The console's Agents page sets these |
| `cache_ttl` | `0` | Seconds to cache search results, keyed by request and caller grants; any sync or ingest change clears it |
| `cache_store` | `$VALKEY_URL` | `valkey://` URL that shares the result cache across replicas; unset keeps it in the process. An outage counts as a miss |

## pipeline

| Key | Default | Meaning |
|---|---|---|
| `sync_interval` | `300` | Seconds between background syncs; `0` disables them |
| `embedder` | `auto` | `auto`, a sentence-transformers model id or local folder, or a mapping such as `{type: onnx, model: ...}` or `{type: openai}`. `null` means keyword search only |
| `reranker` | `auto` | `auto`, `onnx`, `cross-encoder` or a mapping. `null` turns it off |
| `tokenizer` | `auto` | `auto` (`tiktoken` when installed, else `chars`), `chars` or `tiktoken` |
| `parsers` | `{}` | Content type to parser, overriding the [defaults](#parsers) |
| `guardrails` | `[secrets-redaction, prompt-injection-scan, invisible-text, markup-sanitizer, exfiltration-links]` | The gateway's content [guardrail chain](#guardrails), in order |
| `ingest_on_flag` | `index` | `index` or `quarantine`: whether chunks flagged as prompt injection are indexed |
| `memory_on_flag` | `reject` | `store` or `reject`: whether memories flagged as prompt injection are kept |
| `analyzer` | `english` | Keyword analyzer: `english`, `simple` or `snowball:<language>` (`multilingual` extra) |
| `contextualizer` | `lead` | `lead`, `none` or `llm`: context indexed with each chunk |
| `extractor` | `links` | `links` or `llm`: entities and links for the knowledge graph |
| `rewriter` | `conversation` | `conversation` or `llm`: turns follow-up questions into one query for `augment` |
| `summarizer` | none | `llm` adds a summary chunk to long documents |
| `freshness_half_life_days` | `365` | Half-life of the freshness boost; `0` disables it |
| `freshness_weight` | `0.1` | Strength of the freshness boost |
| `memory` | `verbatim` | `verbatim` or `llm`: how messages become memories |
| `memory_scope` | `agent` | `agent`: memories belong to the agent and user pair. `user`: shared by every agent acting for that user |
| `memory_ttl_days` | `0` | Forget memories not updated for this many days; `0` keeps them |
| `memory_capture` | `explicit` | `auto`: `augment` keeps worthwhile user turns without a `remember` call |
| `memory_min_importance` | `0` | Adds and updates rated below this (0 to 1) are not stored |
| `memory_half_life_days` | `0` | Unused memories fade by this half-life and are pruned once faded; `0` turns decay off |
| `memory_token_budget` | `0` | Tokens of memories `augment` adds, up to ten; `0` adds the five most relevant |
| `webhook_secret` | none | HMAC key that enables `POST /cx/v1/hooks/{space_id}`, for example `env:WEBHOOK_SECRET` |
| `golden` | `examples/eval/golden.yaml` | Golden question set for `cx eval` and `cx train` |

The `llm` plugins need `llm.upstream`.

### Defaults chosen by auto

| Key | With the `onnx` extra | Without it |
|---|---|---|
| `embedder` | `Xenova/bge-small-en-v1.5`, int8 ONNX | none: keyword search |
| `reranker` | `Xenova/ms-marco-MiniLM-L-6-v2`, int8 ONNX | none |

## policy

A top-level key. Default: `{type: opa, url: $OPA_URL}` when `OPA_URL` is set, else `grants`.

| Value | Behaviour |
|---|---|
| `grants` | Space `read` and `write` lists decide |
| `{type: opa, url: URL}` | Grants are checked first, then Open Policy Agent may narrow them. With no URL, grants decide alone. An unreachable or failing OPA denies |

| `opa` option | Default | Meaning |
|---|---|---|
| `url` | none | Decision endpoint, for example `env:OPA_URL` |
| `ttl` | `30` | Seconds a decision is cached |
| `timeout` | `2` | Seconds to wait for OPA |
| `threshold` | `3` | Failures in a row before the circuit opens |
| `cooldown` | `10` | Seconds the circuit stays open |

## versions

| Key | Default | Meaning |
|---|---|---|
| `keep` | `5` | Versions kept per space, plus labelled snapshots; `0` turns versioning off |

## events

| Key | Default | Meaning |
|---|---|---|
| `nats` | `$NATS_URL` | NATS server URL (`nats` extra). Ingests from `cx.ingest` and publishes audit records to `cx.audit`. Unset disables events |

:::warning
Messages on `cx.ingest` carry no caller token. Anyone with publish rights on the subject can write to any space, so
restrict them in NATS.
:::

## telemetry

| Key | Default | Meaning |
|---|---|---|
| `otlp_endpoint` | `$OTLP_ENDPOINT` | OTLP/HTTP base URL for traces and audit events. The gateway exports straight to it; unset, traces stay local |

## llm

| Key | Default | Meaning |
|---|---|---|
| `upstream` | none | OpenAI-compatible base URL. Enables `POST /v1/chat/completions`, `ask_table` and the `llm` plugins |
| `api_key` | none | Bearer key for the upstream, for example `env:OPENAI_API_KEY` |
| `model` | `gpt-4o-mini` | Model for the `llm` plugins, text-to-SQL and the grounding judge |
| `guard_output` | `true` | Run guardrails on chat passthrough replies. Streams are held until complete |
| `grounding` | `false` | Ask the model whether each reply is supported by the context |

## admin

A top-level list of grants that may call the admin API and use the console. Default: `[group:admins]`. An empty list
closes the admin API. An admin reads and writes every space and every
document, whatever their grants and access lists, unless its token's `cx:` scopes leave out `cx:admin`.

## console

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Serve the admin endpoints, and the UI at `/console` when it is built |
| `allow_install` | `true` | Let admins install, update and uninstall modules from the console. The module is downloaded from the marketplace, checked and installed on the gateway's host |
| `marketplace` | none | URL of a module marketplace. Unset, modules install from the one built into the image |
| `marketplace_key` | none | PEM public key the marketplace index must be signed with |
| `marketplace_offline` | `false` | Take module dependencies from the marketplace's `deps/` folder (a [mirror](../installation/optional-modules.md#sites-without-internet-access)), never from PyPI |
| `path` | `console/dist` | Folder of the built console |
| `spaces_file` | `.cx/spaces.yaml` | Where console changes are saved |
| `files_root` | `.` | Folder sources created in the console must be inside this folder |
| `uploads_dir` | `.cx/uploads` | Files uploaded in the console, one folder per space |

:::warning
Set `console.allow_install: true` only if admins should be able to install modules.

Changes made in the console (spaces, guardrails, identity, authorization, limits, models and runtime settings) are
saved to `spaces_file` and, while the console is enabled, replace the values from `values.yaml` at startup. `values.yaml` is never rewritten.
:::

## spaces

A mapping from space id to space. The ids `_memory` and `_versions` are reserved.

| Key | Default | Meaning |
|---|---|---|
| `name` | the space id | Display name |
| `description` | empty | Shown to callers in `list_spaces` |
| `read` | `[]` | Grants that may read. An empty list means nobody |
| `write` | `[]` | Grants that may ingest or delete. Writers also need read access |
| `path` | none | Folder synced by the `files` connector |
| `connectors` | `[]` | Further [sources](#connectors) |
| `chunker` | `headings` | `headings`, `whole`, `code`, or a plugin spec |
| `guardrails` | `[]` | Guardrails added for this space, after the gateway's chain |
| `guardrails_off` | `[]` | Gateway guardrails this space skips. `secrets-redaction` cannot be skipped |
| `trust` | `internal` | `internal`, `external` or `public`. A space that is not `internal` also gets `prompt-injection-scan`, `invisible-text`, `markup-sanitizer` and `exfiltration-links`; its flagged content never enters an augmented prompt; and OPA receives `input.trust` |

### Grants

| Grant | Matches |
|---|---|
| `agent:<name>` | The token's `sub` |
| `user:<name>` | `act.sub`, or `on_behalf_of` |
| `group:<name>` | An entry of `groups`, or a plain entry of `roles` |
| `role:<name>` | An entry of `roles` written as `role:<name>` |
| `"*"` | Anyone with a valid token |

An agent acting for a user must pass both its own check and the user's. A document's front-matter `acl.read` narrows
access further inside its space.

## Connectors

`env:NAME` references work in every option.

| `type` | Options (defaults) |
|---|---|
| `files` | `path` (required), `patterns` (`**/*.md`, `**/*.txt`, `**/*.html`, `**/*.csv`), `acl` |
| `github` | `repo` (required), `path`, `ref` (`main`), `token`, `extensions` (`.md`, `.txt`, `.html`), `acl`, `api` (`https://api.github.com`), `raw` (`https://raw.githubusercontent.com`) |
| `confluence` | `base_url` and `space_key` (required), `user`, `token`, `acl`, `page_size` (`50`). Page read restrictions become the document access list |
| `json` | `url` (required), `items` (`$[*]`), `fields` (JSONPaths for `id`, `title`, `content`, `url`, `updated`), `headers`, `acl`, `content_type` (`text/markdown`), `name` (`json`; give each one in a space its own) |
| `upload` | Created by the console for uploaded files |
| `gitlab`, `jira`, `notion`, `slack`, `sitemap` | See [Connectors](../userguide/connectors.md#gitlab-jira-notion-slack-and-websites) |
| `sharepoint` | `tenant`, `client_id`, `client_secret` (or `token`), one of `drive`, `site`, `user`, `path`, `groups`, `users` (`email`), `links` (`false`), `extensions` |
| `google-drive` | one of `folder`, `drive`, `credentials` (or `token`), `subject`, `groups`, `domains`, `links` (`false`), `extensions` |
| `s3` | `bucket`, `access_key`, `secret_key` (required), `prefix`, `region` (`us-east-1`), `endpoint`, `session_token`, `prefixes`, `acl`, `extensions` |
| `zendesk` | `base_url`, `email`, `token` (required), `segments`, `locale` |
| `servicenow` | `base_url` (required), `user` and `password`, or `token`, `knowledge_base`, `criteria`, `page_size` (`100`) |
| `github-issues` | `repo` (required), `token`, `include` (`[issues, pulls]`), `days` (`365`), `comments` (`true`), `acl`, `api` |

`acl` has the form `{read: [grant, ...]}`. Without one, and without permissions from the source, documents are readable
by everyone who may read the space. A space's `path` is the short form of a `files` connector.

```yaml
spaces:
  platform:
    read: [group:engineering]
    connectors:
      - {type: github, repo: acme/platform, token: env:GITHUB_TOKEN}
      - {type: json, name: tickets, url: https://tickets.example.com/api, items: "$.items[*]",
         fields: {id: key, title: summary, content: body}}
```

## Parsers

| Content type | Default parser |
|---|---|
| `text/markdown` | `markdown` |
| `text/plain`, `text/x-code` | `text` |
| `text/html` | `html` |
| `text/csv` | `csv` (option `rows_per_section`, `25`) |
| `application/pdf` | `pdf` (`documents` extra; option `max_pages`, `500`) |
| `application/vnd.openxmlformats-officedocument.wordprocessingml.document` | `docx` (`documents` extra) |

| Other parser | Options (defaults) |
|---|---|
| `docling` | none (`docling` extra) |
| `docling-serve` | `url` (required), `path` (`/v1/convert/file`), `ocr` (`false`), `tables` (`true`), `timeout` (`300`), `api_key` |

```yaml
pipeline:
  parsers:
    application/pdf: {type: docling-serve, url: http://docling:5001, ocr: true}
```

## Chunkers

| `type` | `max_chars` | `overlap` | Chunks by |
|---|---|---|---|
| `headings` | `1600` | `200` | Heading section |
| `whole` | `8000` | `400` | Whole document |
| `code` | `2400` | `0` | Top-level definition |

## Guardrails

| Name | Flag | Options (defaults) |
|---|---|---|
| `secrets-redaction` | `secret_redacted` | none |
| `prompt-injection-scan` | `possible_prompt_injection` | none |
| `pii-redaction` | `pii_redacted` | none |
| `network-pii` | `pii_redacted` | none |
| `invisible-text` | `hidden_text_removed` | none |
| `markup-sanitizer` | `markup_removed` | none |
| `exfiltration-links` | `link_neutralized` | `allow_hosts`: hosts and subdomains whose images and links are kept |
| `denylist` | `term_redacted` | `terms`, `patterns` (regular expressions), `replacement` (`[REDACTED]`). An invalid pattern stops startup |
| `presidio-pii` | `pii_redacted` | `entities`, `language` (`en`), `mode` (`replace`, `mask` or `hash`), `score_threshold` (`presidio` extra) |
| `injection-classifier` | `possible_prompt_injection` | `model`, `file` (`onnx/model.onnx`), `revision`, `threshold` (`0.9`), `threads` (`0`) (`onnx` extra) |
| `safety-classifier` | `unsafe_content` | `url` and `model` (required), `api_key`, `policy`, `timeout` (`10`), `fail_open` (`false`) |
| `remote` | set by the service | `url` (required), `headers`, `timeout` (`10`), `fail_open` (`false`) |

```yaml
pipeline:
  guardrails:
    - secrets-redaction
    - prompt-injection-scan
    - {type: exfiltration-links, allow_hosts: [docs.example.com]}
    - {type: denylist, terms: [Project Falcon], patterns: ['\bORD-\d{6}\b']}
```

:::warning
Keep `secrets-redaction` in `pipeline.guardrails`. A space cannot turn it off, but a gateway chain that omits it does
not run it. Detectors only flag or redact what they recognise; they are not a security boundary.
:::

## Models and other plugins

| Plugin | Options (defaults) |
|---|---|
| `onnx` embedder | `model` (`Xenova/bge-small-en-v1.5`), `file` (`onnx/model_int8.onnx`), `threads` (`0`), `revision`, `query_prefix` |
| `sentence-transformers` embedder | `model` (required) |
| `openai` embedder | `model` (`text-embedding-3-small`), `dimensions` (the model's native size), `url` and `api_key` (`llm.upstream` and `llm.api_key`), `batch_size` (`256`), `hyde` (`false`), `hyde_max_tokens` (`150`) |
| `onnx` reranker | `model` (`Xenova/ms-marco-MiniLM-L-6-v2`), `file` (`onnx/model_int8.onnx`), `threads` (`0`), `revision` |
| `cross-encoder` reranker | `model` (`cross-encoder/ms-marco-MiniLM-L-6-v2`) |
| `tiktoken` tokenizer | `encoding` (`cl100k_base`) |
| `llm` contextualizer | `max_document_chars` (`6000`) |
| `llm` summarizer | `min_chars` (`4000`): shorter documents get no summary |

## Minimal example

```yaml
identity:
  resource: https://cx.example.com
  sso:
    issuer: https://idp.example.com
    client_id: env:SSO_CLIENT_ID
    client_secret: env:SSO_CLIENT_SECRET
    redirect_uri: https://cx.example.com/console/callback

admin: [group:admins]

spaces:
  engineering:
    name: Engineering
    read: [group:engineering]
    write: [group:engineering]
    path: knowledge/engineering
```

Storage comes from `DB_DSN` and `QDRANT_URL`; everything else takes its default.
