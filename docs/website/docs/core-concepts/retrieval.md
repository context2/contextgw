---
title: Retrieval
---

This page explains how `cx` turns a question into cited passages. For request fields and examples, see [Search](../userguide/search.md) and [Augment](../userguide/augment.md).

## Search pipeline

```mermaid
flowchart TB
    Q[Query] --> SC[Resolve readable spaces]
    SC --> CA{Cached?}
    CA -->|yes| OUT[Results]
    CA -->|no| KW[Keyword search BM25]
    CA -->|no| VE[Vector search]
    KW --> F[Reciprocal rank fusion]
    VE --> F
    F --> FR[Freshness boost]
    FR --> RR[Reranker, if any]
    RR --> M[Diversity MMR]
    M --> D[De-duplicate and cap per document]
    D --> EX[Expand neighbours]
    EX --> G[Guardrails and token budget]
    G --> OUT
```

Access filtering happens inside the keyword and vector queries, before any scoring.

## Modes

| Mode | What runs | Available |
|---|---|---|
| `keyword` | BM25 | Always |
| `vector` | Embedding similarity | With an embedder |
| `hybrid` | Both, merged by reciprocal-rank fusion | With an embedder; then the default |

`capabilities` lists the modes available on a running gateway.

## Models

| Setting | `auto` resolves to | Without the extra |
|---|---|---|
| `pipeline.embedder` | bge-small-en-v1.5, int8 ONNX (34 MB), with the `onnx` extra | Keyword search only |
| `pipeline.reranker` | ms-marco-MiniLM-L-6-v2, int8 ONNX (23 MB), with the `onnx` extra | No reranking |
| `pipeline.tokenizer` | `tiktoken` when installed | `chars`, about four characters per token |

The ONNX models run on the CPU without PyTorch and are downloaded once from Hugging Face at pinned revisions. Set `HF_HOME` to choose the cache folder and `HF_HUB_OFFLINE=1` to never download. You can also use any sentence-transformers model (`vector` extra), including one you fine-tuned. Changing the model re-embeds the content on the next sync.

Without a `cx.yaml`, the built-in defaults configure no embedder or reranker. The repository's `cx.yaml` sets both to `auto`.

## What shapes the results

| Feature | How it works | Control |
|---|---|---|
| Contextual chunks | Each chunk is indexed and embedded with its document's title and opening lines, so "Rollback" still matches "payments rollback" | `pipeline.contextualizer`: `lead`, `llm`, `none` |
| Semantic splitting | Long sections split at paragraph, sentence, then word boundaries | Chunker `max_chars`, `overlap` |
| Document summaries | An LLM-written overview chunk per long document (4000 characters or more) | `pipeline.summarizer: llm` |
| Freshness | A gentle half-life boost for recent content, applied before any reranker. A reranker then decides the order | `pipeline.freshness_half_life_days` (365; 0 disables) |
| Reranking | A cross-encoder scores each query and passage pair | `pipeline.reranker` |
| Diversity | Maximal marginal relevance trades score for novelty | Request `diversity`, 0 to 1 |
| De-duplication | Near-duplicate chunks are dropped | Always on |
| Per-document cap | Limits results from one document | Request `max_per_document` |
| Neighbour expansion | Each hit returns with surrounding chunks, permission-checked and never repeated | Request `expand`, 0 to 5 |
| Highlights | Character spans of the words that matched | Always on for queries |
| Filters | By `source` and `updated_after`; unknown filters are rejected | Request `filters` |
| Multilingual keywords | Light English stemming, none, or Snowball. CJK text is split into character bigrams | `pipeline.analyzer`: `english`, `simple`, `snowball:<language>` |
| Result count | Defaults to 10, capped at 50 | `limits.default_top_k`, `limits.max_top_k` |
| Result cache | Keyed by the request, the caller's grants and scope; cleared on writes | `limits.cache_ttl` (off by default) |

## Results

Each result carries `chunk_id`, `document_id`, `space_id`, `content`, `score`, `metadata` (title, heading path, source URL, last update), `highlights` and `flags`. Scores are relative to the best hit and comparable only within one response.

### Token budgets

With `token_budget`, the returned content fits the budget. The last result may be cut and flagged `truncated`. Counts are exact with `tiktoken` and estimated with `chars`.

## Related content

`get_related` starts from a chunk. Documents linked to it, or sharing an entity with it, come first (up to about half of `top_k`), followed by similar chunks. All of them must be readable by the caller.

## Context for language models

`augment` takes a chat-completions request and returns it with a system message of cited context, placed after your own system messages.

- Follow-up questions are resolved: with the `conversation` rewriter, a short or referential last turn borrows the previous one. The `llm` rewriter rewrites it as a standalone query.
- Defaults are `top_k` 5, `token_budget` 1500, `expand` 1 and `max_per_document` 2.
- Context is cited as `[n]`, fenced as reference data, and marked when it looks like prompt injection.
- The caller's relevant memories (up to 5) are added in their own block unless `retrieval.memory` is `false`.
- `retrieval.remember: true` remembers the latest user message.
- Flagged content from spaces that are not `internal` is left out of the prompt.

The [chat passthrough](../tutorials/guard-llm-traffic.md) applies `augment` and then forwards the request to `llm.upstream`.

## Measuring and improving quality

| Command | What it does |
|---|---|
| `cx reindex` | Syncs the knowledge into the store and exits |
| `cx eval --min-recall 0.9 --min-mrr 0.8` | Runs a golden set as real principals and reports recall@k, MRR and hit@1. Exits non-zero on any leak or a score below the threshold, so it can gate CI (`quality` extra) |
| `cx train --epochs 3 --out models/cx-embedder` | Fine-tunes the embedding model on your own sections (heading as query, body as passage), then compares keyword-only, base and tuned models on the golden set (`train` and `quality` extras) |

Set `pipeline.embedder: ./models/cx-embedder` to use a tuned model. Training never uses the golden set, so evaluation stays honest.

## Performance notes

Reads take no lock. A sync looks up document hashes in one query and embeds chunks in batches of 256. `scripts/bench.py` measures search, versioning and sync at the size you choose. Load-test with your own data before sizing a deployment.
