# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Ingestion, vector search, evaluation and training pipelines."""
import os
import shutil
import time
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from contextgw.db.crud import open_store
from contextgw.extensions.quality import evaluate, load_cases, passed, training_pairs
from contextgw.gateway.main import build_app
from contextgw.services.context import Context
from contextgw.services.ingest.pipeline import sync

from ..conftest import DEV, OUTSIDER, ROOT, SECURITY, HashEmbedder

GOLDEN = str(ROOT / "examples" / "eval" / "golden.yaml")


@pytest.fixture
def vctx(cfg):
    store = open_store(cfg)
    sync(store, cfg, HashEmbedder())
    return Context(cfg, store, HashEmbedder())


@pytest.fixture
def live_cfg(cfg, tmp_path):
    """Config whose spaces point at a writable copy of the knowledge folders."""
    shutil.copytree(ROOT / "examples" / "knowledge", tmp_path / "knowledge")
    spaces = {sid: replace(s, path=s.path and str(tmp_path / "knowledge" / sid)) for sid, s in cfg.spaces.items()}
    return replace(cfg, spaces=spaces)


# Ingestion

def test_sync_picks_up_new_and_deleted_files(live_cfg):
    store = open_store(live_cfg)
    sync(store, live_cfg)
    folder = live_cfg.spaces["company"].path
    with open(f"{folder}/holidays.md", "w") as f:
        f.write("# Holidays\nThe office closes for the winter holidays.")
    os.remove(f"{folder}/vendor-integrations.md")
    sync(store, live_cfg)
    docs = store.documents("company", "files")
    assert "holidays" in docs and "vendor-integrations" not in docs


def test_an_emptied_source_is_pruned_but_a_missing_one_is_not(live_cfg):
    store = open_store(live_cfg)
    sync(store, live_cfg)
    folder = live_cfg.spaces["company"].path
    assert store.documents("company", "files")
    moved = f"{folder}-moved"
    os.rename(folder, moved)
    sync(store, live_cfg)  # the folder is gone: a failure, so nothing is deleted
    assert store.documents("company", "files")
    os.rename(moved, folder)
    for name in os.listdir(folder):
        os.remove(f"{folder}/{name}")
    sync(store, live_cfg)  # the folder is there and empty: every document it held goes
    assert store.documents("company", "files") == set()


def test_background_worker_keeps_index_fresh(live_cfg, auth):
    with TestClient(build_app(replace(live_cfg, sync_interval=1))) as client:
        with open(f"{live_cfg.spaces['company'].path}/parking.md", "w") as f:
            f.write("# Parking\nVisitor parking is on level two.")
        headers = auth("random-bot")
        for _ in range(40):
            hits = client.post("/cx/v1/search", json={"query": "visitor parking"}, headers=headers).json()
            if hits["results"]:
                break
            time.sleep(0.1)
        assert hits["results"][0]["document_id"] == "parking"


# Vector and hybrid search

def test_capabilities_advertise_vector_modes(vctx):
    assert vctx.capabilities(DEV)["search"]["modes"] == ["keyword", "vector", "hybrid"]


@pytest.mark.parametrize("mode", ["vector", "hybrid"])
def test_semantic_modes_find_the_right_document(vctx, mode):
    res = vctx.search(DEV, {"query": "roll back the release", "mode": mode})
    assert res["results"][0]["document_id"] == "service-deployment"


@pytest.mark.parametrize("mode", ["keyword", "vector", "hybrid"])
def test_isolation_holds_in_every_mode(vctx, mode):
    query = {"query": "leaked deploy token incident", "mode": mode, "top_k": 50}
    assert "security-incident-review" in {r["document_id"] for r in vctx.search(SECURITY, query)["results"]}
    assert "security-incident-review" not in {r["document_id"] for r in vctx.search(DEV, query)["results"]}
    assert {r["space_id"] for r in vctx.search(OUTSIDER, query)["results"]} <= {"company"}


def test_changing_the_model_reembeds(cfg):
    class Other(HashEmbedder):
        model_id = "hash-64-v2"

    store = open_store(cfg)
    assert sync(store, cfg, HashEmbedder()) > 0
    assert sync(store, cfg, HashEmbedder()) == 0
    assert sync(store, cfg, Other()) > 0


# Evaluation

def test_golden_set_scores_and_has_no_leaks(ctx):
    report = evaluate(ctx, load_cases(GOLDEN), k=5)
    assert report["recall@5"] == 1.0 and report["mrr"] >= 0.9 and report["leaks"] == []
    assert passed(report, min_recall=0.9, min_mrr=0.9)


def test_evaluation_detects_a_leak(ctx):
    cases = [{"query": "deploy rollback", "as": {"agent": "dev-assistant", "groups": ["engineering"]},
              "forbid": ["service-deployment"]}]
    report = evaluate(ctx, cases)
    assert report["leaks"] == [("deploy rollback", "service-deployment")] and not passed(report)


# Training

def test_training_pairs_come_from_sections(ctx, cfg):
    pairs = training_pairs(ctx.store, list(cfg.spaces))
    assert ("Deploying a service Rollback",
            "If error rates rise, roll back to the previous release from the pipeline and open an incident.") in pairs
    assert all(q and p for q, p in pairs)


@pytest.mark.skipif(not os.environ.get("TRAIN_TEST"), reason="downloads a model; set TRAIN_TEST=1")
def test_finetune_produces_a_loadable_model(ctx, cfg, tmp_path):
    from contextgw.extensions.quality import finetune
    from contextgw.models.embedders import SentenceEmbedder

    out = finetune(training_pairs(ctx.store, list(cfg.spaces)), "sentence-transformers/all-MiniLM-L6-v2",
                   str(tmp_path / "model"), epochs=1, batch_size=4)
    assert len(SentenceEmbedder(out).embed(["hello"])[0]) == 384
