# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Model plugins: embedders for vector and hybrid search, rerankers, and tokenizers for token budgets."""

import importlib.util
import logging
import time

from contextgw.core import plugins
from contextgw.core.config import Config
from contextgw.core.model import Embedder

log = logging.getLogger("contextgw")


DEFAULT_MODEL = "Xenova/bge-small-en-v1.5"  # bge-small-en-v1.5 as int8 ONNX: 34 MB
DEFAULT_EMBEDDER = {"type": "onnx", "model": DEFAULT_MODEL, "file": "onnx/model_int8.onnx"}
DEFAULT_RERANKER = {"type": "onnx", "model": "Xenova/ms-marco-MiniLM-L-6-v2", "file": "onnx/model_int8.onnx"}  # 23 MB

# Marketplace models for the onnx module: int8, [CLS]-pooled embedders and one-score rerankers, at pinned revisions
BGE_QUERY = "Represent this sentence for searching relevant passages: "


def _onnx(model: str, revision: str, file: str = "onnx/model_int8.onnx", **extra) -> dict:
    return {"type": "onnx", "model": model, "file": file, "revision": revision, **extra}


EMBEDDERS: dict[str, dict] = {
    "bge-small": {"title": "bge-small", "detail": "English, 384 dimensions", "mb": 34, "spec": DEFAULT_EMBEDDER},
    "arctic-embed-s": {"title": "Arctic Embed S", "detail": "English, 384 dimensions", "mb": 34,
                       "spec": _onnx("Snowflake/snowflake-arctic-embed-s", "e596f507467533e48a2e17c007f0e1dacc837b33",
                                     query_prefix=BGE_QUERY)},
    "bge-base": {"title": "bge-base", "detail": "English, 768 dimensions", "mb": 110,
                 "spec": _onnx("Xenova/bge-base-en-v1.5", "4d6cd88e18e51a5e020c2c305726d76ada9c03cf")},
    "arctic-embed-m": {"title": "Arctic Embed M", "detail": "English, 768 dimensions", "mb": 110,
                       "spec": _onnx("Snowflake/snowflake-arctic-embed-m", "fc74610d18462d218e312aa986ec5c8a75a98152",
                                     query_prefix=BGE_QUERY)},
    "bge-large": {"title": "bge-large", "detail": "English, 1024 dimensions", "mb": 336,
                  "spec": _onnx("Xenova/bge-large-en-v1.5", "dfeef6070b90658e1b391a6940efdb0925c1de6f")},
    "mxbai-embed-large": {"title": "mxbai-embed-large", "detail": "English, 1024 dimensions", "mb": 337,
                          "spec": _onnx("mixedbread-ai/mxbai-embed-large-v1",
                                        "b33106f585b9ce46904ad7443a3b52b7a63e231c", "onnx/model_quantized.onnx",
                                        query_prefix=BGE_QUERY)},
    "bge-m3": {"title": "bge-m3", "detail": "100+ languages, 1024 dimensions", "mb": 568,
               "spec": _onnx("Xenova/bge-m3", "4de13258303883538bd53b696b452bf8099f0858")},
}
RERANKERS: dict[str, dict] = {
    "minilm-l6": {"title": "MiniLM L6", "detail": "English, fastest", "mb": 23, "spec": DEFAULT_RERANKER},
    "jina-tiny": {"title": "Jina Reranker Tiny", "detail": "English", "mb": 33,
                  "spec": _onnx("jinaai/jina-reranker-v1-tiny-en", "aca45de6945b5dc6399abcd2a9c55ded5dc9111f")},
    "minilm-l12": {"title": "MiniLM L12", "detail": "English, more precise", "mb": 34,
                   "spec": _onnx("Xenova/ms-marco-MiniLM-L-12-v2", "42a4a787e30451cf9dbd09080c2a5b8dde332c1e")},
    "mxbai-rerank-xsmall": {"title": "mxbai-rerank xsmall", "detail": "English", "mb": 87,
                            "spec": _onnx("mixedbread-ai/mxbai-rerank-xsmall-v1",
                                          "b5c6e9da73abc3711f593f705371cdbe9e0fe422", "onnx/model_quantized.onnx")},
    "mxbai-rerank-base": {"title": "mxbai-rerank base", "detail": "English", "mb": 244,
                          "spec": _onnx("mixedbread-ai/mxbai-rerank-base-v1",
                                        "800f24c113213a187e65bde9db00c15a2bb12738", "onnx/model_quantized.onnx")},
    "bge-reranker-base": {"title": "bge-reranker base", "detail": "English and Chinese", "mb": 279,
                          "spec": _onnx("Xenova/bge-reranker-base", "280bcc27a84e0b898c251e06fddb25171bd9b101")},
    "bge-reranker-v2-m3": {"title": "bge-reranker v2 m3", "detail": "100+ languages", "mb": 571,
                           "spec": _onnx("onnx-community/bge-reranker-v2-m3-ONNX",
                                         "6f5ff65298512715a1e669753bc754d2bc8f367b")},
}


def catalogue_key(catalogue: dict[str, dict], spec) -> str | None:
    """Which catalogue model a configured spec is, by its model id; None for a model outside the catalogue."""
    model = spec.get("model") if isinstance(spec, dict) else None
    return next((key for key, entry in catalogue.items() if entry["spec"]["model"] == model), None)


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


FALLBACK = {"embedder": (None, "keyword search only"), "reranker": (None, "no reranking"),
            "tokenizer": ("chars", "approximate token counts")}


def optional(kind: str, spec, soft: bool = False, **kwargs):
    """Load an embedder, reranker or tokenizer."""
    try:
        return plugins.load(kind, spec, **kwargs)
    except Exception as e:
        if not (soft or isinstance(e, plugins.NotInstalled)):
            raise
        fallback, meaning = FALLBACK[kind]
        missing = isinstance(e, plugins.NotInstalled)
        log.error("%s unavailable, starting with %s: %s", kind, meaning, e if missing else type(e).__name__,
                  exc_info=not missing)
        return plugins.load(kind, fallback, **kwargs) if fallback else None


def _timed(kind: str, load):
    began = time.monotonic()
    loaded = load()
    log.info("startup: %s %s in %.2fs", kind, "loaded" if loaded else "not loaded", time.monotonic() - began)
    return loaded


def load_embedder(cfg: Config, soft: bool | None = None) -> Embedder | None:
    """`auto`: the default ONNX model when the `onnx` module is installed, else keyword-only search."""
    spec = auto_embedder() if cfg.embedder == "auto" else cfg.embedder
    if spec is None and cfg.embedder == "auto":
        log.info("embedder auto: the onnx module is not installed; using keyword search")
    soft = cfg.console_enabled if soft is None else soft  # soft: a model that fails to load means keyword search
    return _timed("embedder", lambda: optional("embedder", spec, soft=soft, cfg=cfg))  # API embedders read llm.upstream


def load_reranker(cfg: Config, soft: bool | None = None):
    """`auto`: the default ONNX cross-encoder when the `onnx` module is installed, else no reranking."""
    soft = cfg.console_enabled if soft is None else soft  # soft: a model that fails to load means no reranking
    return _timed("reranker", lambda: optional("reranker", auto("reranker", cfg.reranker), soft=soft))


class CharTokenizer:
    """Model-agnostic estimate: about four characters per token."""

    def count(self, text: str) -> int:
        return max(1, len(text) // 4)

    def truncate(self, text: str, tokens: int) -> str:
        return text[: tokens * 4]
