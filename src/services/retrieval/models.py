# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Model plugins: embedders for vector and hybrid search, rerankers, and tokenizers for token budgets."""

import importlib.util
import logging

from contextgw.core import plugins
from contextgw.core.config import Config
from contextgw.core.model import Embedder

log = logging.getLogger("contextgw")


DEFAULT_MODEL = "Xenova/bge-small-en-v1.5"  # bge-small-en-v1.5 as int8 ONNX: 34 MB
DEFAULT_EMBEDDER = {"type": "onnx", "model": DEFAULT_MODEL, "file": "onnx/model_int8.onnx"}
DEFAULT_RERANKER = {"type": "onnx", "model": "Xenova/ms-marco-MiniLM-L-6-v2", "file": "onnx/model_int8.onnx"}  # 23 MB


def auto_embedder() -> dict | None:
    """The small int8 ONNX model when onnxruntime is installed, else none: keyword search."""
    return DEFAULT_EMBEDDER if importlib.util.find_spec("onnxruntime") else None


def auto(kind: str, spec):
    """`auto` for a reranker or tokenizer: the small default when its module is installed, else the built-in."""
    if spec != "auto":
        return spec
    if kind == "reranker":
        return DEFAULT_RERANKER if importlib.util.find_spec("onnxruntime") else None
    return "tiktoken" if importlib.util.find_spec("tiktoken") else "chars"


def load_embedder(cfg: Config) -> Embedder | None:
    """`auto`: the default ONNX model when the `onnx` module is installed, else keyword-only search."""
    spec = auto_embedder() if cfg.embedder == "auto" else cfg.embedder
    if spec is None and cfg.embedder == "auto":
        log.info("embedder auto: the onnx module is not installed; using keyword search")
    return plugins.load("embedder", spec, cfg=cfg)  # API-backed embedders read llm.upstream


class CharTokenizer:
    """Model-agnostic estimate: about four characters per token."""

    def count(self, text: str) -> int:
        return max(1, len(text) // 4)

    def truncate(self, text: str, tokens: int) -> str:
        return text[: tokens * 4]
