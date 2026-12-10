# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Quality: golden-set evaluation, run as real principals so a pass also proves nothing leaked, and fine-tuning
the embedding model on pairs from the indexed knowledge (optional `train` extra); the golden set is never trained on."""

import tempfile
from dataclasses import replace
from pathlib import Path

import yaml

from contextgw.core.config import Config
from contextgw.core.model import Embedder, Principal
from contextgw.db.crud import BaseStore, open_store
from contextgw.providers.sql import scratch
from contextgw.services.context import Context
from contextgw.services.ingest.pipeline import sync
from contextgw.services.retrieval.models import load_embedder


def load_cases(path: str) -> list[dict]:
    return yaml.safe_load(Path(path).read_text())["cases"]


def principal(spec: dict) -> Principal:
    groups = tuple(g if ":" in g else f"group:{g}" for g in spec.get("groups", []))
    return Principal(spec["agent"], spec.get("user"), groups)


def evaluate(ctx: Context, cases: list[dict], k: int = 5, mode: str | None = None) -> dict:
    """Recall@k, MRR and hit@1 (scored by ranx) over cases with `expect`; leaks over cases with `forbid`."""
    import ranx
    qrels: dict[str, dict] = {}  # case -> the documents it expects
    run: dict[str, dict] = {}  # case -> the documents found, scored by rank
    leaks: list[tuple[str, str]] = []
    misses: list[str] = []
    for i, case in enumerate(cases):
        found = ctx.search(principal(case["as"]), {"query": case["query"], "top_k": k, "mode": mode})
        docs = list(dict.fromkeys(r["document_id"] for r in found["results"]))
        leaks += [(case["query"], doc) for doc in case.get("forbid", []) if doc in docs]
        expect = case.get("expect")
        if not expect:
            continue
        qrels[str(i)] = dict.fromkeys(expect, 1)
        run[str(i)] = {doc: 1 / rank for rank, doc in enumerate(docs, 1)} or {"-": 0.0}  # ranx needs one per query
        if not set(docs) & set(expect):
            misses.append(case["query"])
    metrics = {f"recall@{k}": f"recall@{k}", "mrr": "mrr", "hit@1": "hit_rate@1"}
    scores = ranx.evaluate(ranx.Qrels(qrels), ranx.Run(run), list(metrics.values())) if qrels else {}
    return {"cases": len(cases), "k": k, "mode": mode or ctx.modes[-1], "leaks": leaks, "misses": misses,
            **{name: round(float(scores.get(m, 0.0)), 4) for name, m in metrics.items()}}


def evaluate_with(cfg: Config, embedder: Embedder | None, cases: list[dict], k: int = 5) -> dict:
    """Evaluate a candidate model on a throwaway index, leaving the live store untouched."""
    with tempfile.TemporaryDirectory() as tmp, scratch(replace(cfg, audit=f"{tmp}/audit.jsonl")) as throwaway:
        store = open_store(throwaway, embedder and embedder.dimensions)
        sync(store, throwaway, embedder)
        return evaluate(Context(throwaway, store, embedder), cases, k)


COMPARABLE = ("contextualizer", "embedder", "reranker", "analyzer")


def compare_settings(cfg: Config, spec: str, cases: list[dict], k: int = 5) -> int:
    """Score one setting's candidate values side by side; the exit code is 1 when any of them leaks."""
    name, _, listed = spec.partition("=")
    values = [v.strip() for v in listed.split(",") if v.strip()]
    if name not in COMPARABLE or not values:
        raise SystemExit(f"--compare takes <setting>=a,b with a setting from: {', '.join(COMPARABLE)}")
    leaked = False
    for value in values:
        chosen = None if value == "null" or (value == "none" and name != "contextualizer") else value
        candidate = replace(cfg, **{name: chosen})
        r = evaluate_with(candidate, load_embedder(candidate), cases, k)
        leaked = leaked or bool(r["leaks"])
        print(f"{name}={value:<32} recall@{k}={r[f'recall@{k}']:.3f}  mrr={r['mrr']:.3f}  leaks={len(r['leaks'])}")
    return int(leaked)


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
