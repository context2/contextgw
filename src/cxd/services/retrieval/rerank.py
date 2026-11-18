# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Rerankers reorder fused candidates with a slower, more precise model."""
from __future__ import annotations

import math

from cxd.core.model import Chunk


class CrossEncoderReranker:
    """sentence-transformers cross-encoder (optional `vector` extra)."""

    def __init__(self, model: str = "cross-encoder/ms-marco-MiniLM-L-6-v2"):
        from sentence_transformers import CrossEncoder

        self.model = CrossEncoder(model)

    def rerank(self, query: str, candidates: list[Chunk], top_k: int) -> list[tuple[Chunk, float]]:
        if not candidates:
            return []
        logits = self.model.predict([(query, c.text) for c in candidates])
        scored = sorted(zip(candidates, (1 / (1 + math.exp(-float(x))) for x in logits), strict=True),
                        key=lambda cs: -cs[1])
        return scored[:top_k]
