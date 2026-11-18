# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Embedding models for vector and hybrid search (optional `vector` extra)."""
from __future__ import annotations

import importlib.util
import logging

from cxd.core import plugins
from cxd.core.config import Config
from cxd.core.model import Embedder

log = logging.getLogger("cx")


class SentenceEmbedder:
    """Any sentence-transformers model: a hub id or a fine-tuned local folder."""

    def __init__(self, model: str):
        from sentence_transformers import SentenceTransformer

        self.model = SentenceTransformer(model)
        self.model_id = model
        self.dimensions = self.model.get_embedding_dimension()

    def embed(self, texts: list[str]) -> list[list[float]]:
        return self.model.encode(texts, normalize_embeddings=True, batch_size=64).tolist()


DEFAULT_MODEL = "sentence-transformers/all-MiniLM-L6-v2"


def load_embedder(cfg: Config) -> Embedder | None:
    """`auto`: a small local model when sentence-transformers is installed, else keyword-only search."""
    spec = cfg.embedder
    if spec == "auto":
        if importlib.util.find_spec("sentence_transformers") is None:
            log.info("embedder auto: sentence-transformers not installed; using keyword search")
            return None
        spec = {"type": "sentence-transformers", "model": DEFAULT_MODEL}
    return plugins.load("embedder", spec)
