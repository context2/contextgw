# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""An upgrade never strands the gateway: an installed module built for an older version is updated at startup, and
whatever still cannot load falls back instead of stopping the start."""
from dataclasses import dataclass

import pytest

from contextgw.core import plugins
from contextgw.extensions import marketplace
from contextgw.services.ingest.pipeline import Unavailable, load_parsers
from contextgw.services.retrieval import models


@pytest.fixture
def blocked(monkeypatch):
    held = {}
    monkeypatch.setattr(plugins, "BLOCKED", held)
    return held


def test_a_blocked_embedder_reranker_or_tokenizer_falls_back_instead_of_stopping_the_start(blocked, caplog):
    for kind, plugin in (("embedder", "onnx"), ("reranker", "onnx"), ("tokenizer", "tiktoken")):
        blocked[plugins.MARKETPLACE[(kind, plugin)]] = "needs Context Gateway >=0.0.1,<0.2, not 0.2.0"
    assert models.optional("embedder", models.DEFAULT_EMBEDDER) is None
    assert models.optional("reranker", models.DEFAULT_RERANKER) is None
    assert isinstance(models.optional("tokenizer", "tiktoken"), models.CharTokenizer)
    assert "starting with keyword search only" in caplog.text and "<0.2" in caplog.text


def test_other_load_errors_still_stop_the_start(blocked):
    with pytest.raises(ValueError, match="unknown embedder"):
        models.optional("embedder", "no-such-embedder")


def test_a_parser_from_a_blocked_module_fails_its_files_not_the_start(blocked):
    blocked[plugins.MARKETPLACE[("parser", "pdf")]] = "needs Context Gateway <0.2"
    parsers = load_parsers({"application/pdf": "pdf", "text/plain": "text"})
    assert isinstance(parsers["application/pdf"], Unavailable) and not isinstance(parsers["text/plain"], Unavailable)
    with pytest.raises(plugins.NotInstalled, match="<0.2"):
        parsers["application/pdf"].parse(None)


@dataclass
class Cfg:
    console_marketplace: str | None = "https://market.example"


def test_startup_updates_a_blocked_module_from_the_marketplace_then_from_the_image(blocked, monkeypatch, tmp_path):
    blocked.update(onnx="needs <0.2", docling="needs <0.2", gone="was uninstalled")
    (tmp_path / "index.json").write_text("{}")
    monkeypatch.setattr(marketplace, "BUNDLED", tmp_path)
    monkeypatch.setattr(marketplace, "installed_version", lambda name: None if name == "gone" else "0.1.4")
    tried = []

    def install(cfg, name, version=None):
        tried.append((name, cfg.console_marketplace))
        if cfg.console_marketplace:  # the configured marketplace has not been republished yet
            raise marketplace.ContextgwError("not_found", f"the marketplace has no version of '{name}'")
        if name == "docling":
            raise OSError("read-only file system")
        blocked.pop(name)
        return {"version": "0.1.5"}
    monkeypatch.setattr(marketplace, "install", install)

    assert marketplace.heal(Cfg()) == {"onnx": "0.1.5"}
    assert tried == [("onnx", "https://market.example"), ("onnx", None),
                     ("docling", "https://market.example"), ("docling", None)]
    assert "onnx" not in blocked and "docling" in blocked  # docling stays blocked, and falls back where it can


class FakeQdrant:
    """Enough of Qdrant's REST API to create, size and drop one collection."""

    def __init__(self, size):
        self.size, self.calls = size, []

    def __call__(self, request):
        import json

        import httpx

        path, method = request.url.path, request.method
        self.calls.append((method, path))
        if path.endswith("/exists"):
            return httpx.Response(200, json={"result": {"exists": self.size is not None}})
        if method == "GET":
            return httpx.Response(200, json={"result": {"config": {"params": {"vectors": {"size": self.size}}}}})
        if method == "DELETE":
            self.size = None
        elif method == "PUT" and not path.endswith("/index"):
            self.size = json.loads(request.content)["vectors"]["size"]
        return httpx.Response(200, json={"result": True})


def qdrant(monkeypatch, fake):
    import httpx

    from contextgw.providers import qdrant as module

    real = httpx.Client
    monkeypatch.setattr(module.httpx, "Client", lambda **kw: real(transport=httpx.MockTransport(fake), **kw))
    return module.QdrantIndex


def test_a_new_embedder_of_another_size_rebuilds_the_collection_when_the_console_manages_models(monkeypatch):
    fake = FakeQdrant(384)
    index = qdrant(monkeypatch, fake)("http://qdrant:6333", "contextgw", 768, replace_mismatch=True)
    assert index.replaced and index.ready and fake.size == 768
    assert ("DELETE", "/collections/contextgw") in fake.calls


def test_without_the_console_a_size_mismatch_is_still_refused_clearly(monkeypatch):
    fake = FakeQdrant(384)
    with pytest.raises(ValueError, match="384-dimension vectors but the embedder makes 768"):
        qdrant(monkeypatch, fake)("http://qdrant:6333", "contextgw", 768)
    assert fake.size == 384 and not any(method == "DELETE" for method, _ in fake.calls)


def test_the_same_size_keeps_the_collection(monkeypatch):
    fake = FakeQdrant(384)
    index = qdrant(monkeypatch, fake)("http://qdrant:6333", "contextgw", 384, replace_mismatch=True)
    assert not index.replaced and not any(method == "DELETE" for method, _ in fake.calls)


def test_a_model_chosen_in_the_console_that_cannot_load_never_stops_the_start(blocked, caplog):
    assert models.optional("embedder", "no-such-embedder", soft=True) is None
    assert models.optional("reranker", {"type": "onnx", "model": "/nowhere"}, soft=True) is None
    assert "starting with keyword search only" in caplog.text and "starting with no reranking" in caplog.text


def test_a_rebuilt_collection_is_embedded_again_even_for_the_same_model(monkeypatch):
    from contextgw.extensions import console_models

    saved = {"embedded_with": "Xenova/bge-base-en-v1.5"}
    monkeypatch.setattr(console_models, "setting", lambda ctx, key: saved.get(key))
    monkeypatch.setattr(console_models, "save_setting", lambda ctx, key, value: saved.__setitem__(key, value))
    embedded = []

    class Ctx:
        embedder = type("E", (), {"model_id": "Xenova/bge-base-en-v1.5", "embed": lambda self, t: [[0.0]] * len(t)})()
        store = type("S", (), {"index": type("I", (), {"replaced": True})(), "chunks": lambda self, s, g: [],
                               "upsert": lambda self, c, v: embedded.append(c)})()
        cfg = type("C", (), {"spaces": {"handbook": None}})()
        pipeline = type("P", (), {"changed": lambda self: embedded.append("changed")})()
    console_models.reembed(Ctx())
    assert embedded == ["changed"]  # ran through every space, though the recorded model is the same
