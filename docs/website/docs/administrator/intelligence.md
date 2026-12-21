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
| Agent and tool routing | `route` (`kind: agent`, `tool`) | Ranked recommendations with fallbacks, among agents in `intelligence.agents` the caller may see |
| Retrieval relevance | `score` | Each candidate rated, weak ones dropped by the policy. Documents the caller cannot read are never scored |
| Evidence validation | `evaluate` | Sufficient or not, conflict detected, instructions aimed at an agent, and `answer`, `request_clarification` or `abstain`. A signal about evidence quality, not proof an answer is true |
| Federation | `route` (`kind: source`) | The connected sources worth querying, weighted by `source_reliability` |
| Security signals | `risk` | An advisory risk level, and a flag for an agent that spreads across many spaces. It enforces nothing |
| Lifecycle | `lifecycle` (admin) | Documents that look outdated, with the newer version if any. Recommendations only: nothing is archived without a person |

Over MCP, callers get `discover`, `recommend`, `check_evidence` and `assess_risk`, only when intelligence is on. The REST binding also serves `GET decisions`, `usage` and `policies`, `PUT policies`, `POST policies/compare`, and `GET` and `POST review`.

## Policies

Each decision type has a policy: a `threshold`, a `fallback` below it, and for relevance and multi-space routing a `minimum_score`. Set them per type, or per space as `type:space_id`. The defaults in [the reference](../reference/configuration.md#intelligence) are examples, not calibrated values: measure them on your own labelled data.

Policies are versioned. `PUT /cx/v1/intelligence/policies` creates the next version, keeping what you did not change; `POST .../policies/compare` replays recorded decisions under two versions and counts what each would have accepted. Every decision records the version it used.

## Review

A suggestion or recommendation below its threshold lands in the review queue (`GET /cx/v1/intelligence/review`). An admin approves or rejects it. Approval records agreement and never moves, publishes or deletes anything; the console's Intelligence page shows the queue.

## Observability

`GET /cx/v1/intelligence/usage` and the console's Intelligence page show decisions, latency (p50, p95, p99), the confidence distribution, fallback and error rates, tokens and cost per agent, and how often people agreed with the suggestions. Decisions are stored in PostgreSQL ([tables](storage.md)), or in files without it. They hold ids, scores and outcomes, never the content asked about.

An agent sees only its own decisions and usage; an admin sees all.
