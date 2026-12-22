---
title: Intelligence
---

# Intelligence

Intelligence adds decisions beside retrieval: which space holds an answer, what kind of document this is, which passages answer a question, whether the evidence is enough, which agent fits a task. It is optional and off by default; with `intelligence.enabled: false` nothing changes.

Context Gateway keeps owning identity, authorization, governance and delivery. A provider only supplies evidence, and a policy makes the final decision. **A provider never grants or denies access**: JWT validation, space and document grants and OPA decide that, whatever a provider says.

## Providers

| Provider | Use |
|---|---|
| `rules` | The default. Keyword rules and the search index, with no network and no cost. Also the fallback when another provider fails |
| `typesafe` | Typesafe's Jev model over `POST /v1/systemone`. Set `api_key: env:TYPESAFE_API_KEY` and pin `model` (for example `jev-1.16.0`), because aliases move |

```yaml
intelligence:
  enabled: true
  provider: {type: typesafe, api_key: env:TYPESAFE_API_KEY, model: jev-1.16.0}
```

Throttling and overload (408, 429 and 5xx) are retried with backoff. A provider that stays down makes the decision fall back to the `rules` provider, and the policy's fallback applies: a failed provider never auto-accepts. Only content the caller may read is sent, after the space's guardrails (secrets redaction included), cut to `snippet_chars` and `max_candidates`.

## What it does

| Feature | Operation | What you get |
|---|---|---|
| Context discovery | `POST /cx/v1/intelligence/route` (`kind: space`), `discover` | The spaces to search among those the caller may read; "no match" when none fits; several spaces for a query that needs them |
| Document processing | `classify` (`kind: document`), and on every `ingest` | A suggested category, space and metadata; near duplicates; outdated dates. Suggestions never move or publish a document, and a low-confidence one goes to the review queue |
| Agent and tool routing | `route` (`kind: agent`, `tool`) | Ranked recommendations with fallbacks, among agents in `intelligence.agents` and agents named `agent:<name>` in a space's access list, when the caller may see one of their spaces |
| Retrieval relevance | `score` | Each candidate rated, weak ones dropped by the policy. Documents the caller cannot read are never scored |
| Evidence validation | `evaluate` | Sufficient or not, conflict detected, instructions aimed at an agent, and `answer`, `request_clarification` or `abstain`. A signal about evidence quality, not proof an answer is true |
| Federation | `route` (`kind: source`) | The connected sources worth querying, weighted by `source_reliability` |
| Security signals | `risk` | An advisory risk level, and a flag for an agent that spreads across many spaces. It enforces nothing |
| Lifecycle | `lifecycle` (admin) | Documents that look outdated, with the newer version if any. Recommendations only: nothing is archived without a person |

More decisions, all with the same limits:

| Feature | Operation | What you get |
|---|---|---|
| Rerank | on `search` | The search order rearranged by the provider's rating; unchanged if it cannot rate. Off by default |
| Query intent and complexity | `POST intent`, and inside `discover` | The intent, a complexity band and a plan (`top_k`, evidence check), so easy questions take the cheap path. Off by default |
| Knowledge gaps | `GET gaps` (admin) | The terms of searches that found nothing, counted, as topics with no documentation. The query is never kept |
| Contradictions | `POST contradictions` (admin) | Pairs of similar documents that disagree on a fact, queued for review |
| Related terms | `POST expand` | Terms from content the caller may read that are worth adding to a search |
| Token budget | `POST budget` | The most useful passages that fit a token budget |
| Freshness | `POST freshness` | How current each document seems, from its text and dates |
| Source trust | `GET trust` (admin) | How far each space's content can be relied on |
| Sensitivity and owner | in `classify` and `ingest` | A suggested sensitivity level, space trust and owning team, and flags for email addresses, secrets and card numbers |
| Next step | `route` (`kind: step`) | Which operation the caller may use fits the task best |
| Tool-call check | `POST gate` | An advisory `pass`, `review`, `block` or `escalate`; anything but `pass` is queued for review |
| Guard second opinion | `POST guard` | The guardrails' flags with a provider's opinion beside them. It can add a review and never clears what the rules flagged |
| Memory curation | on automatic memory capture | The provider decides whether a message is worth remembering, in place of the rule. Off by default |
| Personalization | `discover` with `personalize` | Passages ranked with the caller's own memories, only when asked. Off by default |
| Judge | `POST judge` (admin) | Ratings for query and candidate pairs, and precision, recall and agreement against what people expected |
| Consistency | `POST consistency` (admin) | How often the answer to one question changes across repeats, past the cache |
| Policy tuning | `POST tune` (admin) | A suggested threshold from what people agreed with. A suggestion only |

Approving a lifecycle recommendation with `apply: true` takes a snapshot of the space and then removes the document, so it can be rolled back. Nothing else acts on its own.

Over MCP, callers get `discover`, `recommend`, `check_evidence`, `assess_risk`, `expand_query`, `next_step` and `check_action`, only when intelligence is on. The REST binding also serves `GET decisions`, `usage` and `policies`, `PUT policies`, `POST policies/compare`, and `GET` and `POST review`.

## Auto discovery

An MCP client such as a Claude connector does not know which space holds an answer. Without help, `search` and `ask` called with no `spaces` search every space the agent may read. Turn on **Auto discovery** for an agent, when you issue its token on the Connect page or on the agent's Auto discovery tab, and the gateway chooses the spaces for it.

With it on, a search that names no `spaces` is routed first: the gateway picks among the spaces the agent may read, then searches only those. Naming `spaces` works as before. The result carries `routing`, with the spaces chosen, the confidence and the outcome, and the audit log records the decision.

| Setting | What it does |
|---|---|
| Spaces it may choose among | A narrower set than everything the agent may read. None chosen means every readable space |
| When it is not sure | `Search them all` (the default), `List the candidates`, or `Return nothing` |
| Also for this agent | Query intent (picks `top_k`), relevance scoring, evidence check, related terms (one retry when nothing is found), risk signal, personalization and next-step hints |

Discovery never widens access: it only chooses among spaces the agent may already read, the search checks access again, and an agent that names a space it may not read still gets `forbidden`. It works on the `rules` provider with no key, and a provider error or timeout falls back to searching, so it never fails a search. A policy named `context_routing:<agent>` gives one agent its own threshold. The setting is also `GET` and `PUT /cx/v1/agents/{agent}/discovery`; an administrator changes it, and an agent may read its own.

## Policies

Each decision type has a policy: a `threshold`, a `fallback` below it, and for relevance and multi-space routing a `minimum_score`. Set them per type, or per space as `type:space_id`. The defaults in [the reference](../reference/configuration.md#intelligence) are examples, not calibrated values: measure them on your own labelled data.

Policies are versioned. `PUT /cx/v1/intelligence/policies` creates the next version, keeping what you did not change; `POST .../policies/compare` replays recorded decisions under two versions and counts what each would have accepted. Every decision records the version it used.

An administrator switches a feature on or off in the console, or with `PUT /cx/v1/intelligence/features` and a body such as `{"features": {"rerank": true}}`. The choice is stored, survives a restart, and wins over `intelligence.features` in values.yaml.

## Review

A suggestion or recommendation below its threshold lands in the review queue (`GET /cx/v1/intelligence/review`). An admin approves or rejects it. Approval records agreement and never moves, publishes or deletes anything; the console's Intelligence page shows the queue.

## Observability

`GET /cx/v1/intelligence/usage` and the console's Intelligence page show decisions, latency (p50, p95, p99), the confidence distribution, fallback and error rates, tokens and cost per agent, and how often people agreed with the suggestions. Decisions are stored in PostgreSQL ([tables](storage.md)), or in files without it. They hold ids, scores and outcomes, never the content asked about.

An agent sees only its own decisions and usage; an admin sees all.
