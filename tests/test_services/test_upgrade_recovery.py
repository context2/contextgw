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
