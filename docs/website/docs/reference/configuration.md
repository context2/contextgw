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
| Data directory | Paths starting with `.contextgw/` resolve against `DATA_DIR`, by default `./.contextgw` beside the configuration file. In the image `DATA_DIR=/data` |
| Relative paths | Other relative paths resolve against the folder of the configuration file. If nothing exists there but the path exists in the working directory (`/app` in the image), that one is used. This covers `storage.audit`, `pipeline.golden`, a space's `path`, a `files` connector's `path`, and a local model folder starting with `.` or `/` |
| Not rewritten | Values containing `://` |
| Service variables | When the file leaves them out, `limits.rate_store` and `limits.cache_store` take `VALKEY_URL`, `events.nats` takes `NATS_URL`, `telemetry.otlp_endpoint` takes `OTLP_ENDPOINT`, and `policy` becomes `{type: opa, url: $OPA_URL}` when `OPA_URL` is set. A value in the file wins. Shown as `$NAME` below |
| Plugin specs | A built-in name, `package.module:Class`, or a mapping with `type` and constructor options. See [Writing plugins](../developers/plugins.md) |
| Omitted or `null` keys | Take the default in the tables below |

:::note
**Default** below means the value used when your file omits the key. The `values.yaml` shipped in the repository lists the settings you are most likely to change; everything else takes these defaults.
:::

## Without a configuration file

The built-in defaults are: issuer `contextgw`, audience `cx`, a local key set at `.contextgw/jwks.json` (created on
first run) and no spaces. Everything else takes the defaults below.

## identity

| Key | Default | Meaning |
|---|---|---|
| `resource` | the request's base URL | Public URL of the gateway, used in RFC 9728 metadata. Set it behind a proxy |
| `sso` | none | People sign in to the console with an OpenID Connect application: `issuer`, `client_id`, `client_secret` (leave out for a public client), `redirect_uri` and `access` (`allowed_domains`, `require_roles`, `mode`: `auto`, `approval` or `deny`). See [Web console](../administrator/console.md#sign-in) and `SSO.md` |
| `token_registry` | `file` | Where tokens issued here are recorded: `file` (`tokens.json` beside the key set) or `postgres` (a `tokens` table every replica shares; tokens in an existing `tokens.json` are imported on first use) |

The gateway's own issuer, audience and key set are fixed: `identity.issuer`, `audience`, `jwks` and `provider` stop startup if set, as do the removed `admin`, `orgs`, `default_org` and a space's `org`. A person is an admin by the identity provider's role `admin`, and a token by `cx token --role admin`.

:::danger
Anyone who can read the private key can mint any token. Keep it in a secret and out of images.
:::

## storage

| Key | Default | Meaning |
|---|---|---|
| `dsn` | none | PostgreSQL connection string, required |
| `audit` | `.contextgw/audit.jsonl` | Audit log, one JSON record per line |
| `audit_retention_days` | `7` | Remove audit lines older than this many days. `0` keeps them. See [Retention](../administrator/storage.md#retention) |
| `retention_interval_hours` | `24` | Hours between sweeps of old audit lines and memories past `memory_ttl_days`. Must be above `0` |

`DB_DSN` takes precedence over `dsn`. Without a DSN, or without the pgvector extension in the database, the gateway exits at startup. See [Storage](../administrator/storage.md).

## limits

| Key | Default | Meaning |
|---|---|---|
| `max_top_k` | `50` | Upper bound on results per request |
| `default_top_k` | `10` | Results when a request sets no `top_k` |
| `rate_per_minute` | `0` | Requests per minute per agent, sliding window; `0` disables |
| `user_rate_per_minute` | `0` | Requests per minute per user across agents; `0` disables |
| `rate_store` | `$VALKEY_URL` | `valkey://` or `redis://` URL that shares counters across replicas; unset keeps them in the process |
| `agent_rate_per_minute` | `{}` | Agent name to its own `rate_per_minute`, over the one above; `0` is no limit. The console's Agents page sets these |
| `token_rate_per_minute` | `0` | Requests per minute for each token issued here, sliding window; a token's own limit (`cx token --rate`) wins; `0` disables |
| `tokens_per_day` | `0` | Returned tokens per agent per day; `0` disables |
| `agent_tokens_per_day` | `{}` | Agent name to its own `tokens_per_day`, over the one above; `0` is no limit. The console's Agents page sets these |
| `mcp_tool_timeout` | `25` | Seconds an MCP tool may run before the caller gets an error naming the timeout; `0` disables |
| `cache_ttl` | `0` | Seconds to cache search results, keyed by request and caller grants; any sync or ingest change clears it |
| `cache_store` | `$VALKEY_URL` | `valkey://` URL that shares the result cache across replicas; unset keeps it in the process. An outage counts as a miss |

## pipeline

| Key | Default | Meaning |
|---|---|---|
| `sync_interval` | `300` | Seconds between background syncs; `0` disables them |
| `startup_sync` | `background` | `background` serves at once and indexes behind it; `wait` indexes before serving |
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
| `memory_ttl_days` | `0` | Forget memories not updated for this many days, including those of owners who no longer read them; `0` keeps them. Pinned memories stay |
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
| `otlp_endpoint` | `$OTLP_ENDPOINT` | OTLP/HTTP base URL for traces, audit events and metrics. The gateway exports straight to it; unset, traces stay local |

## metrics

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `false` | Record metrics and send them over OTLP to `telemetry.otlp_endpoint` once a minute. Off, nothing is recorded |

See [Metrics](../administrator/observability.md#metrics).

## intelligence

Off by default; see [Intelligence](../administrator/intelligence.md). Every number below is a starting value to calibrate on your own labelled data.

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `false` | Turn on decisions beside retrieval: routing, classification, relevance, evidence, risk, lifecycle |
| `provider` | `rules` | `rules` (no network), `typesafe`, or `{type: typesafe, api_key: env:TYPESAFE_API_KEY, model: jev-1.16.0, base_url, timeout, retries}` |
| `features` | all `true` | `context_discovery`, `document_classification`, `retrieval_scoring`, `evidence_validation`, `agent_routing`, `security_assessment`, `lifecycle`, `federation`, each `true` or `false` |
| `policies` | see below | Per decision type, or `type:space_id`: `threshold`, `fallback`, `minimum_score`, `enabled`. Seeds policy version `v1` |
| `agents` | `[]` | Describes agents that can be recommended: `name`, `description`, `capabilities`, `visible_to` (grants), `available`; agents named `agent:<name>` in a space's access list are offered too |
| `source_reliability` | `{}` | Space id to a weight that multiplies its rank when choosing sources |
| `cache_ttl` | `300` | Seconds a provider answer is reused for the same question. `0` disables |
| `cache_size` | `2000` | Provider answers kept for reuse |
| `snippet_chars` | `2000` | Characters of any one passage or document sent to the provider |
| `max_candidates` | `20` | Passages or documents sent to the provider in one request |
| `document_passages` | `3` | Chunks of a document sent when the document stands for its text |
| `price_per_million` | `0.042` | USD per million provider input tokens, to attribute cost |
| `stale_after_days` | `730` | Documents dated or updated longer ago are flagged outdated. `0` is off |
| `duplicate_threshold` | `0.8` | Fingerprint overlap (0 to 1) above which documents are near copies |
| `superseded_similarity` | `0.4` | Overlap above which a newer document may replace an older one |
| `fingerprint_size` | `64` | Hashes in a document fingerprint |
| `shingle_words` | `3` | Words in each hashed shingle |
| `categories` | seven kinds | Kind of document to the words that describe it, for classification suggestions |
| `flag_threshold` | `0.5` | A yes/no signal at or above this is reported as present |
| `risk_window` | `600` | Seconds over which an agent's spread across spaces is watched |
| `risk_spread` | `4` | Spaces one agent may ask about inside that window before it is flagged |
| `risk_memory` | `200` | Spaces remembered per agent for that check |
| `risk_scores` | `[0.9, 0.6, 0.05]` | Rules provider: score for a bypass attempt, a broad request, and neither |
| `lifecycle_weights` | `old 0.3, rarely_retrieved 0.2, superseded 0.5` | Weight of each lifecycle signal in the rules provider |
| `rare_retrievals` | `2` | A document retrieved this often or less counts as rarely used |
| `rules_none_weight` | `0.1` | Rules provider: weight of "none of these" against a full match |
| `rules_sharpness` | `2` | Rules provider: exponent that widens the gap between the best match and the rest |
| `affinity_hits` | `20` | Rules provider: keyword hits across spaces that show where a query belongs |
| `compare_window` | `5000` | Recorded decisions replayed when two policy versions are compared |
| `decisions_keep` | `20000` | Decisions kept; older ones are trimmed |
| `confidence_buckets` | `5` | Bands in the confidence distribution |
| `intents` | five kinds | Intent (`lookup`, `how-to`, `troubleshoot`, `compare`, `overview`) to the words that describe it |
| `complexity_levels` | three levels | The rubric a query's complexity is scored against |
| `complexity_bands` | `[0.7, 1.5]` | Score cutoffs between `simple`, `moderate` and `complex` |
| `plans` | see below | Per band: `top_k` and whether `discover` runs the evidence check |
| `words_per_level` | `8` | Rules provider: query words that add one level of complexity |
| `rerank_weight` | `0.7` | Weight (0 to 1) of the provider's rating against the search score when reranking |
| `gap_terms` | `6` | Terms kept of a search that found nothing. The query itself is never kept |
| `gap_keep` | `500` | Knowledge gaps kept; the least asked are dropped |
| `expand_terms` | `20` | Candidate terms considered for a query expansion |
| `chars_per_token` | `4` | Estimate used to fit passages in a token budget |
| `freshness_levels` | `outdated, somewhat dated, current` | The rubric freshness is scored against |
| `trust_levels` | `internal 1.0, external 0.6, public 0.3` | Rules provider: a space's `trust` setting to its trust score |
| `trust_criteria` | three levels | The rubric source trust is scored against |
| `sensitivity_levels` | `public`, `internal`, `confidential` | Least to most sensitive, each with words that describe it |
| `sensitivity_trust` | public, internal, internal | Sensitivity level to the space `trust` to suggest |
| `teams` | `{}` | Owning team to words that describe it. Empty turns team suggestions off |
| `gate_actions` | `pass`, `review`, `block`, `escalate` | Least to most severe outcome of a tool-call check |
| `consistency_runs` | `5` | Most times one question is asked to measure how often its answer flips |
| `steps` | ten operations | Operation to what it is for, for next-step recommendations |
| `tune_min_reviews` | `10` | Reviewed decisions needed before a threshold is suggested |
| `discovery_mode` | `off` | `off` or `auto`: how an agent finds content until one is set for it in the console. With `auto`, a search that names no space is routed first |
| `discovery_fallback` | `all` | When routing is not sure: `all` searches every space it may choose among, `candidates` lists them, `none` returns nothing |
| `discovery_features` | see below | What an auto-discovering agent also gets: `query_intent`, `retrieval_scoring`, `evidence_validation`, `query_expansion`, `security_assessment`, `personalization`, `next_steps`. Each also needs its intelligence feature on |
| `discovery_hints` | `empty`, `thin` | The next tools to suggest when a search finds nothing (`expand_query`, `recommend`) or too little (`check_evidence`, `fetch_document`) |
| `expand_retry_terms` | `3` | Related terms added to a search that found nothing, for one retry |
| `tune_precision` | `0.95` | Share of accepted suggestions people agreed with, which a suggested threshold aims for |

The `features` that start off, because each costs a provider call per request, are `rerank`, `query_intent`, `memory_curation` and `personalization`. The ones that start on besides the first eight are `knowledge_gaps`, `contradictions`, `query_expansion`, `content_budget`, `freshness`, `source_trust`, `tool_gate`, `guard_opinion`, `judge`, `consistency` and `tuning`. Default `discovery_features`: `retrieval_scoring`, `evidence_validation`, `query_expansion` and `next_steps` on; `query_intent`, `security_assessment` and `personalization` off. Default `plans`: `simple` `top_k` 3 without the evidence check, `moderate` 5 with it, `complex` 10 with it.

Default `policies`: `context_routing` 0.85 then `manual_selection`; `document_classification` 0.90 then `human_review`; `retrieval_relevance` 0.60 and minimum score 0.75, then `return_unfiltered_candidates`; `evidence_validation` 0.70 then `abstain`; `agent_routing` 0.70 then `manual_selection`; `source_selection` 0.60 then `all_sources`; `security_assessment` 0.70 then `deny_sensitive_operation`; `lifecycle` 0.80 then `human_review`.

## llm

| Key | Default | Meaning |
|---|---|---|
| `upstream` | none | OpenAI-compatible base URL. Enables `POST /v1/chat/completions`, `ask_table` and the `llm` plugins |
| `api_key` | none | Bearer key for the upstream, for example `env:OPENAI_API_KEY` |
| `model` | `gpt-4o-mini` | Model for the `llm` plugins, text-to-SQL and the grounding judge |
| `guard_output` | `true` | Run guardrails on chat passthrough replies. Streams are held until complete |
| `grounding` | `false` | Ask the model whether each reply is supported by the context |

## console

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Serve the admin endpoints, and the UI at `/console` when it is built |
| `allow_install` | `true` | Let admins install, update and uninstall modules from the console. The module comes from the image's own index, is checked and is installed on the gateway's host |

:::warning
Set `console.allow_install: false` if admins should not be able to install modules.
:::

Spaces created in the console are saved to `.contextgw/spaces.yaml` in the data directory and, while the console is enabled, replace the values from `values.yaml` at startup. `values.yaml` is never rewritten.

## orgs

Organizations keep each customer's spaces, tokens and agents apart. `root` always exists and cannot be deleted; a space or token that names no organization belongs to `default_org`. See [Organizations](../administrator/organizations.md).

| Key | Default | Meaning |
|---|---|---|
| `default_org` | `root` | Where a token with no `org` claim, and a new space, belong |
| `orgs.<id>.name` | the id | Display name |
| `orgs.<id>.description` | empty | What it is for |
| `orgs.<id>.parent` | none | The organization this one is inside; an admin of the parent reaches it |
| `orgs.<id>.logo_url` | empty | A logo for the console |
| `orgs.<id>.status` | `active` | `active` or `suspended`: a suspended organization refuses every call and keeps its data |

A space names its organization with `org`. Organizations declared here cannot be changed or deleted in the console.

## control

Lets a separate control plane manage this gateway: organizations, plans, usage. Nothing here is set by default and without `issuer` the API does not exist. See [Control plane](../administrator/control-plane.md).

| Key | Default | Meaning |
|---|---|---|
| `issuer` | unset | The issuer of the control plane's tokens (also `CONTROL_PLANE_ISSUER`). Setting it mounts `/cx/v1/control` |
| `audience` | `contextgw-control` | The audience those tokens must name |
| `secret` | unset | A shared secret of at least 32 characters for HS256 tokens (also `CONTROL_PLANE_SECRET`) |
| `jwks` | unset | A JWKS URL or file for tokens signed with an asymmetric key; one of `secret` or `jwks` is required |
| `max_age` | `600` | Longest lifetime, in seconds, of a control plane token |
| `meter_flush` | `5` | Seconds between writes of the buffered usage counters |
| `console_host` | unset | A host, such as `console.example.com`, whose `/` opens the console |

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
| `audit_retention_days` | unset | Days to keep audit lines that touch this space. Unset uses `storage.audit_retention_days`; `0` keeps them. Set in `values.yaml` only |
| `topics` | `[]` | Words that describe what the space is about. [Intelligent discovery](../administrator/intelligence.md) reads them with the name and description |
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
| `github-issues` | `repo` (required), `token`, `include` (`[issues, pulls]`), `days` (`365`), `comments` (`true`), `acl`, `api` |
| `bookstack`, `outline`, `mediawiki`, `wikipedia`, `discourse`, `canvas`, `guru`, `linear`, `asana`, `clickup`, `freshdesk`, `testrail`, `youtrack`, `productboard`, `airtable`, `xenforo`, `zulip`, `discord`, `teams`, `outlook`, `gmail`, `email`, `zoom`, `fireflies`, `gong`, `hubspot`, `salesforce`, `bitbucket`, `braintrust`, `web`, `dropbox`, `box`, `egnyte`, `onedrive`, `google-storage`, `r2`, `oracle-storage` | Each with its own settings and `acl`: see [More connectors](../userguide/connectors.md#more-connectors) |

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

spaces:
  engineering:
    name: Engineering
    read: [group:engineering]
    write: [group:engineering]
    path: knowledge/engineering
```

Storage comes from `DB_DSN`; everything else takes its default.
