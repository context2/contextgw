# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""The default small models: int8 ONNX embedder and reranker. Runs only where the onnx module is installed."""
import math

import pytest

pytest.importorskip("onnxruntime")

from cx.core import plugins  # noqa: E402
from cx.core.model import Chunk  # noqa: E402
from cx.services.retrieval.models import DEFAULT_EMBEDDER, DEFAULT_RERANKER  # noqa: E402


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


def test_default_reranker_puts_the_answer_first():
    reranker = plugins.load("reranker", DEFAULT_RERANKER)
    passages = [chunk("Lunch is served at noon in the cafeteria."),
                chunk("To roll back a deployment, run make rollback with the previous release tag.")]
    ranked = reranker.rerank("how do I roll back a deployment", passages, 2)
    assert ranked[0][0].text.startswith("To roll back") and 0 <= ranked[1][1] <= ranked[0][1] <= 1
