# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Small int8 ONNX models on the CPU (`onnx` extra): an embedder and a cross-encoder reranker, with no PyTorch.

A model is a Hugging Face repository (downloaded once into the hub cache) or a local folder holding the ONNX file and
`tokenizer.json`."""
import math
from pathlib import Path

from cx.core.model import Chunk

MAX_TOKENS = 512  # both default models are BERT-sized
BATCH = 32


def _files(model: str, file: str) -> tuple[str, str]:
    """The ONNX file and tokenizer for a model: from a local folder, else from the hub cache."""
    folder = Path(model)
    if folder.is_dir():
        return str(folder / file), str(folder / "tokenizer.json")
    from huggingface_hub import hf_hub_download

    return hf_hub_download(model, file), hf_hub_download(model, "tokenizer.json")


class _Onnx:
    def __init__(self, model: str, file: str, threads: int = 0):
        import onnxruntime
        from tokenizers import Tokenizer

        weights, vocab = _files(model, file)
        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = threads  # 0 lets onnxruntime choose
        self.session = onnxruntime.InferenceSession(weights, options, providers=["CPUExecutionProvider"])
        self.inputs = {i.name for i in self.session.get_inputs()}
        self.tokenizer = Tokenizer.from_file(vocab)
        self.tokenizer.enable_truncation(MAX_TOKENS)
        self.tokenizer.enable_padding()

    def _run(self, encodings) -> list:
        import numpy as np

        feed = {"input_ids": np.array([e.ids for e in encodings], dtype=np.int64),
                "attention_mask": np.array([e.attention_mask for e in encodings], dtype=np.int64),
                "token_type_ids": np.array([e.type_ids for e in encodings], dtype=np.int64)}
        return self.session.run(None, {k: v for k, v in feed.items() if k in self.inputs})


class OnnxEmbedder(_Onnx):
    """A sentence embedder: the [CLS] vector, normalised, as BGE models are trained to be used."""

    def __init__(self, model: str = "Xenova/bge-small-en-v1.5", file: str = "onnx/model_int8.onnx", threads: int = 0):
        super().__init__(model, file, threads)
        self.model_id = model
        self.dimensions = len(self.embed(["dimensions"])[0])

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
                 threads: int = 0):
        super().__init__(model, file, threads)

    def rerank(self, query: str, candidates: list[Chunk], top_k: int) -> list[tuple[Chunk, float]]:
        scores: list[float] = []
        for start in range(0, len(candidates), BATCH):
            pairs = [(query, c.text) for c in candidates[start:start + BATCH]]
            logits = self._run(self.tokenizer.encode_batch(pairs))[0]
            scores.extend(1 / (1 + math.exp(-float(row[0]))) for row in logits)
        return sorted(zip(candidates, scores, strict=True), key=lambda cs: -cs[1])[:top_k]
