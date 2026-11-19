# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Model plugins: embedders for vector and hybrid search, rerankers, and tokenizers for token budgets."""

import importlib.util
import logging

from cx.core import plugins
from cx.core.config import Config
from cx.core.model import Embedder

log = logging.getLogger("cx")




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




class CharTokenizer:
    """Model-agnostic estimate: about four characters per token."""

    def count(self, text: str) -> int:
        return max(1, len(text) // 4)

    def truncate(self, text: str, tokens: int) -> str:
        return text[: tokens * 4]


