# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Model plugins: sentence-transformers embedders and cross-encoder rerankers (`vector` extra), and tiktoken
token counts (`tiktoken` extra)."""
import math

from contextgw.core.model import Chunk


class SentenceEmbedder:
    """Any sentence-transformers model: a hub id or a fine-tuned local folder."""

    def __init__(self, model: str):
        from sentence_transformers import SentenceTransformer

        self.model = SentenceTransformer(model)
        self.model_id = model
        self.dimensions = self.model.get_embedding_dimension()

    def embed(self, texts: list[str]) -> list[list[float]]:
        return self.model.encode(texts, normalize_embeddings=True, batch_size=64).tolist()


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


class TiktokenTokenizer:
    """Exact counts for OpenAI-style BPE encodings (optional `tiktoken` extra)."""

    def __init__(self, encoding: str = "cl100k_base"):
        import tiktoken

        self.enc = tiktoken.get_encoding(encoding)

    def count(self, text: str) -> int:
        return max(1, len(self.enc.encode(text)))

    def truncate(self, text: str, tokens: int) -> str:
        return self.enc.decode(self.enc.encode(text)[:tokens])
