# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Fine-tuning pipeline for the embedding model (optional `train` extra).

Pairs are built from the indexed knowledge itself: each section's heading path is the
query and its body is the positive passage. The golden set is never trained on, so
evaluation stays an honest before-and-after comparison.
"""
from __future__ import annotations

from cxd.db.crud import BaseStore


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
