# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Small int8 ONNX models on the CPU (`onnx` extra): an embedder and a cross-encoder reranker, with no PyTorch."""
import math
import os
from contextlib import suppress
from pathlib import Path

from contextgw.core.model import Chunk

MAX_TOKENS = 512  # both default models are BERT-sized
BATCH = 32
# Commits the defaults are pinned to, so an upstream change can never silently alter vectors or scores.
REVISIONS = {"Xenova/bge-small-en-v1.5": "ea104dacec62c0de699686887e3f920caeb4f3e3",
             "Xenova/ms-marco-MiniLM-L-6-v2": "a09144355adeed5f58c8ed011d209bf8ee5a1fec"}
BAKED = os.environ.get("MODELS_HUB_CACHE")  # the image's own hub cache, read before the one in the data folder
BGE_QUERY = "Represent this sentence for searching relevant passages: "  # bge's instruction for short queries


def _download(model: str, file: str, revision: str | None) -> str:
    """One file of a model: from the models shipped in the image when it is there, else from the hub cache."""
    from huggingface_hub import hf_hub_download

    if BAKED and revision:
        with suppress(Exception):  # not shipped in the image: the hub cache in the data folder has or fetches it
            return hf_hub_download(model, file, revision=revision, cache_dir=BAKED, local_files_only=True)
    return hf_hub_download(model, file, revision=revision)


def _files(model: str, file: str, revision: str | None) -> tuple[str, str]:
    """The ONNX file and tokenizer for a model: from a local folder, else from the hub cache at a fixed revision."""
    folder = Path(model)
    if folder.is_dir():
        return str(folder / file), str(folder / "tokenizer.json")
    revision = revision or REVISIONS.get(model)
    return _download(model, file, revision), _download(model, "tokenizer.json", revision)


class _Onnx:
    def __init__(self, model: str, file: str, threads: int = 0, revision: str | None = None):
        import onnxruntime
        from tokenizers import Tokenizer

        weights, vocab = _files(model, file, revision)
        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = threads  # 0 lets onnxruntime choose
        self.session = onnxruntime.InferenceSession(weights, options, providers=["CPUExecutionProvider"])
        self.inputs = {i.name for i in self.session.get_inputs()}
        spec = Tokenizer.from_file(vocab)
        if hasattr(spec, "compile"):  # tokenizers 1: truncation and padding are set, then the spec is compiled
            from tokenizers import Padding, Truncation
            spec.truncation = Truncation(max_length=MAX_TOKENS)
            spec.padding = Padding()  # each batch pads to its longest row, on the right, with id 0
            self.tokenizer = spec.compile()
        else:  # tokenizers 0.22 and 0.23, which sentence-transformers needs, so Vector Search and this can share one
            spec.enable_truncation(max_length=MAX_TOKENS)
            spec.enable_padding()
            self.tokenizer = spec

    def _run(self, encodings) -> list:
        import numpy as np

        feed = {"input_ids": np.array([e.ids for e in encodings], dtype=np.int64),
                "attention_mask": np.array([e.attention_mask for e in encodings], dtype=np.int64),
                "token_type_ids": np.array([e.type_ids for e in encodings], dtype=np.int64)}
        return self.session.run(None, {k: v for k, v in feed.items() if k in self.inputs})


class OnnxEmbedder(_Onnx):
    """A sentence embedder: the [CLS] vector, normalised, as BGE models are trained to be used."""

    def __init__(self, model: str = "Xenova/bge-small-en-v1.5", file: str = "onnx/model_int8.onnx", threads: int = 0,
                 revision: str | None = None, query_prefix: str | None = None):
        super().__init__(model, file, threads, revision)
        self.model_id = model
        english_bge = "bge-" in model and "-en" in model
        self.query_prefix = (BGE_QUERY if english_bge else "") if query_prefix is None else query_prefix
        self.dimensions = len(self.embed(["dimensions"])[0])  # also loads the model now, not on the first search

    def embed_query(self, text: str) -> list[float]:
        """A search query: with the model's instruction, so short questions match long passages."""
        return self.embed([self.query_prefix + text])[0]

    def embed(self, texts: list[str]) -> list[list[float]]:
        import numpy as np

        vectors = []
        for start in range(0, len(texts), BATCH):
            hidden = self._run(self.tokenizer.encode_batch(texts[start:start + BATCH]))[0]
            cls = hidden[:, 0]
            vectors.extend((cls / np.maximum(np.linalg.norm(cls, axis=1, keepdims=True), 1e-12)).tolist())
        return vectors


class OnnxReranker(_Onnx):
    """A cross-encoder: scores each (query, passage) pair, as a probability."""

    def __init__(self, model: str = "Xenova/ms-marco-MiniLM-L-6-v2", file: str = "onnx/model_int8.onnx",
                 threads: int = 0, revision: str | None = None):
        super().__init__(model, file, threads, revision)

    def rerank(self, query: str, candidates: list[Chunk], top_k: int) -> list[tuple[Chunk, float]]:
        scores: list[float] = []
        for start in range(0, len(candidates), BATCH):
            pairs = [(query, c.text) for c in candidates[start:start + BATCH]]
            logits = self._run(self.tokenizer.encode_batch(pairs))[0]
            scores.extend(1 / (1 + math.exp(-float(row[0]))) for row in logits)
        return sorted(zip(candidates, scores, strict=True), key=lambda cs: -cs[1])[:top_k]
