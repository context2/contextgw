# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The console's runtime settings and operations: admin-only, applied at once, saved, and back after a restart."""
from dataclasses import replace

import pytest
import yaml
from fastapi.testclient import TestClient

from contextgw.gateway.main import build_app

from ..conftest import ROOT

BASE = "/cx/v1/admin/console"


@pytest.fixture
def dist(tmp_path):
    folder = tmp_path / "dist"
    folder.mkdir()
    (folder / "index.html").write_text("<!doctype html>")
    return folder


def app_for(cfg, dist, **options):
    return TestClient(build_app(replace(cfg, console_enabled=True, console_path=str(dist), **options)))


@pytest.fixture
def admin(auth):
    return auth("ops-bot", role="admin")


def settings(c, admin, **changes):
    current = c.get(f"{BASE}/runtime", headers=admin).json()
    body = {k: current[k] for k in ("max_top_k", "default_top_k", "cache_ttl", "sync_interval", "analyzer",
                                    "freshness_half_life_days", "freshness_weight", "memory_scope", "memory_ttl_days",
                                    "versions_keep", "golden")}
    return c.put(f"{BASE}/runtime", json=body | changes, headers=admin)


def test_runtime_settings_are_admin_only(cfg, dist, auth):
    with app_for(cfg, dist) as c:
        assert c.get(f"{BASE}/runtime").status_code == 401
        assert c.get(f"{BASE}/runtime", headers=auth("dev-assistant", groups=["engineering"])).status_code == 403
        assert c.post(f"{BASE}/sync", json={}, headers=auth("dev-assistant", groups=["engineering"])).status_code == 403


def test_runtime_settings_apply_at_once_and_are_saved(cfg, dist, admin, auth):
    with app_for(cfg, dist) as c:
        r = settings(c, admin, max_top_k=3, default_top_k=2, cache_ttl=60, sync_interval=600)
        assert r.status_code == 200, r.text
        assert r.json()["max_top_k"] == 3 and r.json()["reindexing"] is False
        assert c.get("/cx/v1/capabilities", headers=admin).json()["search"]["max_top_k"] == 3
        dev = auth("dev-assistant", groups=["engineering"])
        found = c.post("/cx/v1/search", json={"query": "deploy", "top_k": 50}, headers=dev).json()["results"]
        assert len(found) <= 3
    with open(cfg.console_spaces_file) as f:
        saved = yaml.safe_load(f)["settings"]["runtime"]
    assert saved["cache_ttl"] == 60 and saved["sync_interval"] == 600
    with app_for(cfg, dist) as c:  # a restart keeps them
        assert c.get(f"{BASE}/runtime", headers=admin).json()["max_top_k"] == 3


def test_inconsistent_runtime_settings_are_refused(cfg, dist, admin):
    with app_for(cfg, dist) as c:
        assert settings(c, admin, max_top_k=5, default_top_k=10).status_code in (400, 422)
        assert settings(c, admin, sync_interval=3).status_code in (400, 422)
        assert settings(c, admin, analyzer="klingon").status_code in (400, 422)
        assert settings(c, admin, golden="/no/such/golden.yaml").status_code == 400


def test_a_new_analyzer_re_indexes_and_infrastructure_is_not_editable(cfg, dist, admin):
    with app_for(cfg, dist) as c:
        r = settings(c, admin, analyzer="simple")
        assert r.status_code == 200 and r.json()["reindexing"] is True
        assert not {"nats", "storage", "otlp_endpoint"} & set(r.json())  # set before startup, never here
        r = settings(c, admin, nats="nats://elsewhere:4222", otlp_endpoint="http://x:4318")
        assert r.status_code == 200  # ignored, never saved
    with open(cfg.console_spaces_file) as f:
        assert not {"nats", "otlp_endpoint"} & set(yaml.safe_load(f)["settings"]["runtime"])


def test_sync_now_for_one_space_or_all(cfg, dist, admin):
    with app_for(cfg, dist) as c:
        r = c.post(f"{BASE}/sync", json={"space_id": "engineering", "force": True}, headers=admin)
        assert r.status_code == 202 and r.json()["spaces"] == [{"space_id": "engineering"}]
        everything = c.post(f"{BASE}/sync", json={}, headers=admin).json()["spaces"]
        assert [s["space_id"] for s in everything] == list(cfg.spaces)
        assert c.post(f"{BASE}/sync", json={"space_id": "nope"}, headers=admin).status_code == 404


def test_admins_see_and_forget_every_agents_memories(cfg, dist, admin, auth):
    with app_for(cfg, dist) as c:
        alice = auth("dev-assistant", act="alice")
        bob = auth("dev-assistant", act="bob")
        for said, who in (("I deploy with canary releases", alice), ("I prefer blue-green", bob)):
            assert c.post("/cx/v1/memories", json={"messages": said}, headers=who).status_code == 201
        agents = {a["agent"]: a for a in c.get(f"{BASE}/agents", headers=admin).json()["agents"]}
        owners = {o["user"]: o["memories"] for o in agents["dev-assistant"]["owners"]}
        assert set(owners) == {"alice", "bob"} and "canary" in owners["alice"][0]["content"]
        assert "tokens_per_day" in agents["dev-assistant"]["usage"]

        one = owners["alice"][0]["memory_id"]
        assert c.post(f"{BASE}/memories/forget", json={"memory_id": one}, headers=admin).json()["forgotten"] == [one]
        assert c.post(f"{BASE}/memories/forget", json={"memory_id": one}, headers=admin).status_code == 404
        r = c.post(f"{BASE}/memories/forget", json={"agent": "dev-assistant", "user": "bob"}, headers=admin)
        assert len(r.json()["forgotten"]) == 1
        assert c.get("/cx/v1/memories", headers=bob).json()["results"] == []
        assert c.post(f"{BASE}/memories/forget", json={}, headers=admin).status_code in (400, 422)


def test_evaluation_runs_the_golden_set_against_the_live_spaces(cfg, dist, admin):
    pytest.importorskip("ranx")
    with app_for(cfg, dist, golden=str(ROOT / "examples/eval/golden.yaml")) as c:
        r = c.post(f"{BASE}/evaluate", json={"k": 5}, headers=admin)
        assert r.status_code == 200, r.text
        report = r.json()
        assert report["cases"] > 0 and report["leaks"] == [] and report["recall@5"] > 0
        assert c.post(f"{BASE}/evaluate", json={"mode": "vector"}, headers=admin).status_code == 400


def test_evaluation_never_spends_agents_quotas(cfg, dist, admin):
    pytest.importorskip("ranx")
    with app_for(cfg, dist, golden=str(ROOT / "examples/eval/golden.yaml"), tokens_per_day=1) as c:
        assert c.post(f"{BASE}/evaluate", json={}, headers=admin).status_code == 200
        assert c.post(f"{BASE}/evaluate", json={}, headers=admin).status_code == 200


def test_evaluation_needs_a_golden_set(cfg, dist, admin):
    with app_for(cfg, dist, golden=None) as c:
        assert c.post(f"{BASE}/evaluate", json={}, headers=admin).status_code == 400


def test_conformance_is_admin_only(cfg, dist, auth):
    with app_for(cfg, dist) as c:
        assert c.post(f"{BASE}/conformance", headers=auth("dev-assistant", groups=["engineering"])).status_code == 403
