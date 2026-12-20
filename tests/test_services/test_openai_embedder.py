# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The OpenAI-compatible embedder against a live HTTP stand-in: batching, dimensions, HyDE and failures."""
import json
from dataclasses import replace

import pytest

from contextgw.core import plugins
from contextgw.core.model import ContextgwError
from contextgw.models.openai import OpenAIEmbedder
from contextgw.services.retrieval.models import load_embedder


def vectors(n: int, dims: int = 4) -> dict:
    return {"data": [{"index": i, "embedding": [float(i)] * dims} for i in reversed(range(n))]}  # out of order


def llm(cfg, stub):
    return replace(cfg, llm_upstream=f"{stub.url}/v1", llm_api_key="sk-test")


def test_embeds_in_order_and_batches(cfg, stub):
    stub.routes["/v1/embeddings"] = [(200, {}, vectors(2)), (200, {}, vectors(1))]
    embedder = OpenAIEmbedder(llm(cfg, stub), batch_size=2)
    out = embedder.embed(["a", "b", ""])
    assert out == [[0.0] * 4, [1.0] * 4, [0.0] * 4]
    assert stub.hits("/v1/embeddings") == 2
    assert embedder.dimensions == 1536 and embedder.model_id == "openai:text-embedding-3-small@1536"
    assert all(h["authorization"] == "Bearer sk-test" for p, h in stub.seen if p == "/v1/embeddings")


def test_dimensions_and_probe(cfg, stub):
    shortened = OpenAIEmbedder(llm(cfg, stub), model="text-embedding-3-large", dimensions=256)
    assert shortened.dimensions == 256 and shortened.model_id.endswith("@256")
    stub.routes["/v1/embeddings"] = (200, {}, vectors(1, dims=7))
    assert OpenAIEmbedder(llm(cfg, stub), model="custom-embedder").dimensions == 7  # unknown model: probed once


def test_hyde_adds_a_hypothetical_answer(cfg, stub):
    stub.routes["/v1/chat/completions"] = (200, {}, {"choices": [{"message": {"content": "Restart the worker."}}]})
    stub.routes["/v1/embeddings"] = (200, {}, vectors(1))
    embedder = OpenAIEmbedder(llm(cfg, stub), hyde=True)
    assert embedder.embed_query("how do I recover the ledger?") == [0.0] * 4
    assert stub.hits("/v1/chat/completions") == 1


def test_hyde_falls_back_when_the_llm_fails(cfg, stub):
    stub.routes["/v1/chat/completions"] = (503, {}, b"")
    stub.routes["/v1/embeddings"] = (200, {}, vectors(1))
    assert OpenAIEmbedder(llm(cfg, stub), hyde=True).embed_query("question") == [0.0] * 4


def test_failures_raise_without_leaking_the_key(cfg, stub):
    stub.routes["/v1/embeddings"] = (401, {}, json.dumps({"error": "bad key"}).encode())
    with pytest.raises(ContextgwError) as e:
        OpenAIEmbedder(llm(cfg, stub)).embed(["text"])
    assert e.value.code == "unavailable" and "sk-test" not in e.value.message


def test_needs_an_endpoint(cfg):
    with pytest.raises(ValueError):
        OpenAIEmbedder(replace(cfg, llm_upstream=None))


def test_loaded_by_name_with_the_config(cfg, stub):
    assert plugins.BUILTIN["embedder"]["openai"] == "contextgw.models.openai:OpenAIEmbedder"
    embedder = load_embedder(replace(llm(cfg, stub), embedder={"type": "openai", "dimensions": 512}))
    assert isinstance(embedder, OpenAIEmbedder) and embedder.dimensions == 512
