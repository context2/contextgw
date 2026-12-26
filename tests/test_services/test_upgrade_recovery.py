# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""An upgrade never strands the gateway: an installed module built for an older version is updated at startup."""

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


def test_startup_updates_a_blocked_module_from_the_image(blocked, monkeypatch):
    blocked.update(onnx="needs <0.2", docling="needs <0.2", gone="was uninstalled")
    monkeypatch.setattr(marketplace, "installed_version", lambda name: None if name == "gone" else "0.1.4")
    tried = []

    def install(cfg, name, version=None):
        tried.append(name)
        if name == "docling":
            raise OSError("read-only file system")
        blocked.pop(name)
        return {"version": "0.1.5"}
    monkeypatch.setattr(marketplace, "install", install)

    assert marketplace.heal(None) == {"onnx": "0.1.5"}
    assert tried == ["onnx", "docling"]
    assert "onnx" not in blocked and "docling" in blocked  # docling stays blocked until it can be updated


def test_a_model_chosen_in_the_console_that_cannot_load_never_stops_the_start(blocked, caplog):
    assert models.optional("embedder", "no-such-embedder", soft=True) is None
    assert models.optional("reranker", {"type": "onnx", "model": "/nowhere"}, soft=True) is None
    assert "starting with keyword search only" in caplog.text and "starting with no reranking" in caplog.text


def test_dropped_vectors_are_embedded_again_even_for_the_same_model(monkeypatch):
    from contextgw.extensions import console_models

    saved = {"embedded_with": "Xenova/bge-base-en-v1.5"}
    monkeypatch.setattr(console_models, "setting", lambda ctx, key: saved.get(key))
    monkeypatch.setattr(console_models, "save_setting", lambda ctx, key, value: saved.__setitem__(key, value))
    embedded = []

    class Ctx:
        embedder = type("E", (), {"model_id": "Xenova/bge-base-en-v1.5", "embed": lambda self, t: [[0.0]] * len(t)})()
        store = type("S", (), {"replaced": True, "chunks": lambda self, s, g: [],
                               "upsert": lambda self, c, v: embedded.append(c)})()
        cfg = type("C", (), {"spaces": {"handbook": None}})()
        pipeline = type("P", (), {"changed": lambda self: embedded.append("changed")})()
    console_models.reembed(Ctx())
    assert embedded == ["changed"]  # ran through every space, though the recorded model is the same


def test_at_startup_models_that_cannot_load_leave_keyword_search(cfg, caplog):
    from concurrent.futures import Future
    from dataclasses import replace

    from contextgw.db.crud import open_store
    from contextgw.services.context import Context

    caplog.set_level("INFO", logger="contextgw")
    nowhere = {"type": "onnx", "model": "/nowhere"}
    broken = replace(cfg, embedder=nowhere, reranker=nowhere)
    embedder = models.load_embedder(broken, soft=True)
    reranker: Future = Future()
    reranker.set_result(models.load_reranker(broken, soft=True))
    ctx = Context(broken, open_store(broken), embedder, reranker)
    assert embedder is None and ctx.reranker is None and ctx.modes == ["keyword"]
    assert "starting with keyword search only" in caplog.text and "starting with no reranking" in caplog.text
    assert "startup: embedder not loaded" in caplog.text
