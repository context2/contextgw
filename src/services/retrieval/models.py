# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Model plugins: embedders for vector and hybrid search, rerankers, and tokenizers for token budgets."""

import importlib.util
import logging
import math

from cxd.core import plugins
from cxd.core.config import Config
from cxd.core.model import Chunk, Embedder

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


class CharTokenizer:
    """Model-agnostic estimate: about four characters per token."""

    def count(self, text: str) -> int:
        return max(1, len(text) // 4)

    def truncate(self, text: str, tokens: int) -> str:
        return text[: tokens * 4]


class TiktokenTokenizer:
    """Exact counts for OpenAI-style BPE encodings (optional `tiktoken` extra)."""

    def __init__(self, encoding: str = "cl100k_base"):
        import tiktoken

        self.enc = tiktoken.get_encoding(encoding)

    def count(self, text: str) -> int:
        return max(1, len(self.enc.encode(text)))

    def truncate(self, text: str, tokens: int) -> str:
        return self.enc.decode(self.enc.encode(text)[:tokens])
