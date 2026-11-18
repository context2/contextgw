# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Quality: golden-set evaluation, run as real principals so a pass also proves nothing leaked, and fine-tuning
the embedding model on pairs from the indexed knowledge (optional `train` extra); the golden set is never trained on."""

import tempfile
from dataclasses import replace
from pathlib import Path

import yaml

from cxd.core.config import Config
from cxd.core.model import Embedder, Principal
from cxd.db.crud import BaseStore, open_store
from cxd.services.context import Context
from cxd.services.ingest.pipeline import sync


def load_cases(path: str) -> list[dict]:
    return yaml.safe_load(Path(path).read_text())["cases"]


def principal(spec: dict) -> Principal:
    groups = tuple(g if ":" in g else f"group:{g}" for g in spec.get("groups", []))
    return Principal(spec["agent"], spec.get("user"), groups)


def evaluate(ctx: Context, cases: list[dict], k: int = 5, mode: str | None = None) -> dict:
    """Recall@k, MRR and hit@1 (scored by ranx) over cases with `expect`; leaks over cases with `forbid`."""
    import ranx
    qrels, run, leaks, misses = {}, {}, [], []
    for i, case in enumerate(cases):
        found = ctx.search(principal(case["as"]), {"query": case["query"], "top_k": k, "mode": mode})
        docs = list(dict.fromkeys(r["document_id"] for r in found["results"]))
        leaks += [(case["query"], d) for d in case.get("forbid", []) if d in docs]
        if expect := case.get("expect"):
            qrels[str(i)] = dict.fromkeys(expect, 1)
            run[str(i)] = {d: 1 / n for n, d in enumerate(docs, 1)} or {"-": 0.0}  # ranx needs a ranking per query
            misses += [] if set(docs) & set(expect) else [case["query"]]
    metrics = {f"recall@{k}": f"recall@{k}", "mrr": "mrr", "hit@1": "hit_rate@1"}
    scores = ranx.evaluate(ranx.Qrels(qrels), ranx.Run(run), list(metrics.values())) if qrels else {}
    return {"cases": len(cases), "k": k, "mode": mode or ctx.modes[-1], "leaks": leaks, "misses": misses,
            **{name: round(float(scores.get(m, 0.0)), 4) for name, m in metrics.items()}}


def evaluate_with(cfg: Config, embedder: Embedder | None, cases: list[dict], k: int = 5) -> dict:
    """Evaluate a candidate model on a throwaway index, leaving the live store untouched."""
    with tempfile.TemporaryDirectory() as tmp:
        scratch = replace(cfg, backend="sqlite", db=f"{tmp}/eval.db", audit=f"{tmp}/audit.jsonl")
        store = open_store(scratch)
        sync(store, scratch, embedder)
        return evaluate(Context(scratch, store, embedder), cases, k)


def passed(report: dict, min_recall: float = 0.0, min_mrr: float = 0.0) -> bool:
    return not report["leaks"] and report[f"recall@{report['k']}"] >= min_recall and report["mrr"] >= min_mrr


def training_pairs(store: BaseStore, spaces: list[str]) -> list[tuple[str, str]]:
    """(query, passage) pairs from every section; an offline admin task, so all chunks are used."""
    pairs = []
    for chunk in store.chunks(spaces, []):
        head, _, body = chunk.text.partition("\n\n")
        if body.strip():
            pairs.append((head.replace(" > ", " "), body))
    return pairs


def finetune(pairs: list[tuple[str, str]], base: str, out: str, epochs: int = 1, batch_size: int = 16) -> str:
    """Contrastive fine-tune with in-batch negatives; saves the model to `out`."""
    from datasets import Dataset
    from sentence_transformers import (
        SentenceTransformer,
        SentenceTransformerTrainer,
        SentenceTransformerTrainingArguments,
    )
    from sentence_transformers.losses import MultipleNegativesRankingLoss
    from sentence_transformers.training_args import BatchSamplers

    model = SentenceTransformer(base)
    data = Dataset.from_dict({"anchor": [q for q, _ in pairs], "positive": [p for _, p in pairs]})
    args = SentenceTransformerTrainingArguments(
        output_dir=f"{out}/.checkpoints", num_train_epochs=epochs, per_device_train_batch_size=batch_size,
        learning_rate=2e-5, warmup_steps=0.1, save_strategy="no", report_to="none", seed=42,
        batch_sampler=BatchSamplers.NO_DUPLICATES)
    SentenceTransformerTrainer(model=model, args=args, train_dataset=data,
                               loss=MultipleNegativesRankingLoss(model)).train()
    model.save(out)
    return out
