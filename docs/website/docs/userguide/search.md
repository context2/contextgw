---
title: Search
---

`search` returns ranked, cited chunks from the spaces you may read. Access filtering happens before ranking, so hidden documents cannot change results, order or scores.

```bash
curl -s localhost:8080/cx/v1/search -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{
    "query": "how do I roll back a deployment?",
    "spaces": ["engineering"],
    "top_k": 5,
    "token_budget": 2000,
    "filters": {"updated_after": "2026-01-01T00:00:00Z"},
    "expand": 1,
    "max_per_document": 2
  }'
```

## Request

| Field | Default | Notes |
|---|---|---|
| `query` | required | Up to 8,000 characters |
| `spaces` | all readable | Naming one you cannot read answers `forbidden` |
| `mode` | `hybrid` with an embedder, else `keyword` | `keyword`, `vector`, `hybrid` |
| `top_k` | `limits.default_top_k` (10) | Capped at `limits.max_top_k` (50) |
| `token_budget` | none | Total returned content fits within it; the last result may be cut and flagged `truncated` |
| `filters.source` | none | List of source names, such as `files`, `github`, `confluence`, `push` |
| `filters.updated_after` | none | ISO 8601 with a time zone. Unknown filters are rejected |
| `expand` | 0 | 0 to 5 neighbouring chunks around each hit; permission-checked, never repeated |
| `max_per_document` | none | Cap results per document |
| `diversity` | 0 | 0 to 1, maximal marginal relevance: trades score for novelty |

## Response

Each result has `chunk_id`, `document_id`, `space_id`, `content`, `score`, `metadata` (title, heading path, source, source URL, last update), `highlights` and `flags`. The response also has `usage.tokens_returned` and `request_id`.

- `score` is relative to the best hit, and comparable only within one response.
- `highlights` lists the character spans of words that matched the query.
- `flags` come from [guardrails](../administrator/guardrails.md). Treat all content as untrusted data.

## Follow a result

```bash
curl -s "localhost:8080/cx/v1/chunks/c_0123456789ab/related?top_k=5" -H "Authorization: Bearer $TOKEN"
```

`get_related` returns linked documents and documents sharing an entity first, then similar chunks. Use [`fetch_document`](documents.md#fetch-a-document) for the full text.

## Retrieval quality

| Feature | How | Control |
|---|---|---|
| Hybrid search | BM25 and vectors, merged by reciprocal-rank fusion | `pipeline.embedder` |
| Contextual chunks | Each chunk is indexed with its document's title and opening lines | `pipeline.contextualizer` |
| De-duplication | Near-duplicate chunks are always dropped | `max_per_document`, `diversity` |
| Reranking | A cross-encoder re-orders candidates | `pipeline.reranker` |
| Freshness | Recent content gets a gentle half-life boost, before any reranker | `pipeline.freshness_half_life_days` (365; 0 disables), `pipeline.freshness_weight` (0.1) |
| Semantic splitting | Long sections split at paragraph, sentence, then word boundaries | [chunker](documents.md#chunkers) |
| Document summaries | An overview chunk per long document | `pipeline.summarizer: llm` |
| Follow-up questions | "And how do I undo it?" borrows the previous turn in [`augment`](augment.md) | `pipeline.rewriter: conversation` or `llm` |
| Multilingual | One analyzer per deployment; CJK character bigrams | `pipeline.analyzer` |
| Knowledge graph | Entities and document links | `pipeline.extractor` |

## Models

```yaml
pipeline:
  embedder: auto    # auto | null | a sentence-transformers model id or local folder
  reranker: auto    # auto | null | onnx | cross-encoder
  tokenizer: auto   # auto | chars | tiktoken
```

| Slot | `auto` resolves to | Alternatives | Install |
|---|---|---|---|
| Embedder | `Xenova/bge-small-en-v1.5`, int8 ONNX (34 MB, CPU, no PyTorch); keyword only if not installed | `{type: onnx, model: ..., file: ...}`; any sentence-transformers or fine-tuned model | `onnx`; `vector` |
| Reranker | `Xenova/ms-marco-MiniLM-L-6-v2`, int8 ONNX (23 MB); off if not installed | `onnx`, `cross-encoder` | `onnx`; `vector` |
| Tokenizer | `tiktoken` if installed, else `chars` (4 characters per token) | `chars`, `tiktoken` | `tiktoken` |

If `values.yaml` omits these keys, all three are `auto`. `capabilities` reports the modes actually available.

The default models download from Hugging Face on first use. Set `HF_HOME` to choose where, or `HF_HUB_OFFLINE=1` to never download.

### Marketplace models

With the `onnx` module installed, the console's **Models** page offers more int8 ONNX models on the CPU, each pinned to a Hugging Face revision so its vectors and scores never change underneath you. Changing the embedder applies after a restart and re-embeds every space; a reranker applies at once.

| Embedder | Languages | Dimensions | Size |
|---|---|---|---|
| bge-small (default) | English | 384 | 34 MB |
| Arctic Embed S | English | 384 | 34 MB |
| bge-base | English | 768 | 110 MB |
| Arctic Embed M | English | 768 | 110 MB |
| bge-large | English | 1024 | 336 MB |
| mxbai-embed-large | English | 1024 | 337 MB |
| bge-m3 | 100+ | 1024 | 568 MB |

| Reranker | Languages | Size |
|---|---|---|
| MiniLM L6 (default) | English | 23 MB |
| Jina Reranker Tiny | English | 33 MB |
| MiniLM L12 | English | 34 MB |
| mxbai-rerank xsmall | English | 87 MB |
| mxbai-rerank base | English | 244 MB |
| bge-reranker base | English, Chinese | 279 MB |
| bge-reranker v2 m3 | 100+ | 571 MB |

## Result cache

`limits.cache_ttl` seconds caches search results. Entries are keyed by the request, the caller's grants and scope, so callers with different access never share one. Any write clears the cache. See [Limits](../administrator/limits.md).

## Measure and improve

Keep a golden set of questions, each run as a real principal:

```yaml
cases:
  - query: what happened with the leaked deploy token
    as: {agent: sec-assistant, groups: [engineering, security]}
    expect: [security-incident-review]
  - query: what happened with the leaked deploy token
    as: {agent: dev-assistant, groups: [engineering]}
    forbid: [security-incident-review]
```

```bash
pip install -e ".[quality]"
cx eval --min-recall 0.9 --min-mrr 0.8   # golden set from pipeline.golden, or --golden; k from --k (5)
```

`cx eval` reports recall@k, MRR and hit@1, and exits non-zero on any leak or a score below the threshold. Use it as a CI gate.

Fine-tune the embedding model on your own sections (heading as query, body as passage):

```bash
pip install -e ".[train,quality]"
cx train --epochs 3 --out models/contextgw-embedder   # compares keyword-only, base and tuned on the golden set
# then set pipeline.embedder: ./models/contextgw-embedder
cx eval --min-recall 0.9 --min-mrr 0.8
```

Nothing is trained on the golden set. Vector candidates pass the same access checks as keyword matches. Changing the model re-embeds synced documents on the next sync.

## Performance

Reads take no lock. Qdrant filters on the caller's access payload before scoring, and hits are re-checked against Postgres. Postgres takes the top 1,000 keyword candidates by `ts_rank` (term frequency only) before BM25. Syncs look up all document hashes in one query and embed chunks in batches of 256. `scripts/bench.py` measures search, versioning and sync at any size. See [Storage](../administrator/storage.md).
