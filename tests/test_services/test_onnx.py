# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The default small models: int8 ONNX embedder and reranker. Runs only where the onnx module is installed."""
import math

import pytest

pytest.importorskip("onnxruntime")

from contextgw.core import plugins
from contextgw.core.model import Chunk
from contextgw.services.retrieval.models import DEFAULT_EMBEDDER, DEFAULT_RERANKER


def chunk(text: str) -> Chunk:
    return Chunk(chunk_id=text[:8], document_id=text[:8], space_id="s", text=text, metadata={}, acl={"read": ["*"]})


def test_default_embedder_is_small_normalised_and_meaningful():
    embedder = plugins.load("embedder", DEFAULT_EMBEDDER)
    query, near, far = embedder.embed(["how do I roll back a deployment",
                                       "Rolling back a release to the previous version",
                                       "The office cafeteria opens at nine"])
    assert embedder.dimensions == 384 and embedder.model_id == "Xenova/bge-small-en-v1.5"
    assert math.isclose(sum(x * x for x in query), 1.0, rel_tol=1e-4)
    dot = lambda a, b: sum(x * y for x, y in zip(a, b, strict=True))  # noqa: E731
    assert dot(query, near) > dot(query, far)


def test_onnx_tokenizer_truncates_and_pads(tmp_path, monkeypatch):
    """Tokenizers 1 compiles truncation and padding; the old enable_truncation call no longer exists."""
    from types import SimpleNamespace

    from tokenizers import Tokenizer
    from tokenizers.models import WordLevel
    from tokenizers.pre_tokenizers import Whitespace

    from contextgw.models.onnx import _Onnx

    vocab = Tokenizer(WordLevel({"[PAD]": 0, "[UNK]": 1, "aa": 2}, unk_token="[UNK]"))
    vocab.pre_tokenizer = Whitespace()
    vocab.save(str(tmp_path / "tokenizer.json"))
    (tmp_path / "model.onnx").write_bytes(b"")

    class Session:
        def get_inputs(self):
            return [SimpleNamespace(name=name) for name in ("input_ids", "attention_mask", "token_type_ids")]

    monkeypatch.setattr("onnxruntime.InferenceSession", lambda *_a, **_k: Session())
    runner = _Onnx(str(tmp_path), "model.onnx")
    short, long = runner.tokenizer.encode_batch(["aa", " ".join(["aa"] * 600)])
    assert len(short.ids) == len(long.ids) == 512
    assert short.attention_mask.count(1) == 1 and short.attention_mask.count(0) == 511
    pair = runner.tokenizer.encode_batch([("aa", "aa aa")])[0]
    assert pair.ids[0] == 2 and 1 in pair.type_ids


def test_default_reranker_puts_the_answer_first():
    reranker = plugins.load("reranker", DEFAULT_RERANKER)
    passages = [chunk("Lunch is served at noon in the cafeteria."),
                chunk("To roll back a deployment, run make rollback with the previous release tag.")]
    ranked = reranker.rerank("how do I roll back a deployment", passages, 2)
    assert ranked[0][0].text.startswith("To roll back") and 0 <= ranked[1][1] <= ranked[0][1] <= 1
