# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""The web console module: off unless configured, admin-only, audited, and installing only when allowed."""
import json
import subprocess
from dataclasses import replace
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from cx.extensions import console
from cx.gateway.main import build_app

BASE = "/cx/v1/admin/console"


@pytest.fixture
def dist(tmp_path):
    folder = tmp_path / "dist"
    folder.mkdir()
    (folder / "index.html").write_text("<!doctype html><title>Context Gateway console</title>")
    return folder


def app_for(cfg, dist, **console_options):
    options = {"console_enabled": True, "console_path": str(dist), **console_options}
    return TestClient(build_app(replace(cfg, **options)))


@pytest.fixture
def admin(auth):
    return auth("ops-bot", groups=["cx-admins"])


def test_console_is_off_by_default(client, admin):
    assert client.get(f"{BASE}/modules", headers=admin).status_code == 404
    assert "console" not in client.get("/console/").text.lower()


def test_console_serves_the_ui_and_needs_admin(cfg, dist, admin, auth):
    with app_for(cfg, dist) as c:
        assert "Context Gateway console" in c.get("/console/").text
        assert c.get(f"{BASE}/modules").status_code == 401
        assert c.get(f"{BASE}/modules", headers=auth("dev-assistant", groups=["engineering"])).status_code == 403
        assert c.get(f"{BASE}/modules", headers=admin).status_code == 200


def test_modules_list_every_part_and_its_status(cfg, dist, admin):
    with app_for(cfg, dist) as c:
        view = c.get(f"{BASE}/modules", headers=admin).json()
    parts = {(m["module"], m["kind"], m["name"]): m for m in view["modules"]}
    assert parts[("guardrails", "guardrail", "secrets-redaction")]["active"] is True
    assert parts[("guardrails", "guardrail", "pii-redaction")]["active"] is False
    assert parts[("providers", "store", "sqlite")] == {"module": "providers", "kind": "store", "name": "sqlite",
                                                           "extra": None, "installed": True, "active": True}
    assert parts[("models", "embedder", "sentence-transformers")]["extra"] == "vector"
    assert {m["module"] for m in view["modules"]} == {"providers", "guardrails", "models", "extensions", "core"}
    extras = {x["name"] for x in view["extras"]}
    assert {"vector", "postgres", "presidio"} <= extras and not {"all", "dev"} & extras
    assert view["install_enabled"] is False


def test_installing_is_off_unless_allowed(cfg, dist, admin, monkeypatch):
    calls = []
    monkeypatch.setattr(subprocess, "run", lambda *a, **k: calls.append(a) or None)
    with app_for(cfg, dist) as c:
        r = c.post(f"{BASE}/modules/install", json={"extra": "presidio"}, headers=admin)
    assert r.status_code == 403 and "allow_install" in r.json()["detail"] and calls == []


def test_installing_runs_pip_for_the_extras_own_requirements(cfg, dist, admin, monkeypatch):
    calls = []

    def fake_pip(args, **_):
        calls.append(args)
        return subprocess.CompletedProcess(args, 0, "", "")

    monkeypatch.setattr(subprocess, "run", fake_pip)
    with app_for(cfg, dist, console_allow_install=True) as c:
        done = c.post(f"{BASE}/modules/install", json={"extra": "presidio"}, headers=admin)
        unknown = c.post(f"{BASE}/modules/install", json={"extra": "evil; rm -rf /"}, headers=admin)
        bundle = c.post(f"{BASE}/modules/install", json={"extra": "all"}, headers=admin)
    assert done.status_code == 200 and done.json()["packages"] == console.extras()["presidio"]
    assert calls == [[calls[0][0], "-m", "pip", "install", *console.extras()["presidio"]]]  # never arbitrary packages
    assert unknown.status_code == 404 and bundle.status_code == 404


def test_failed_installs_report_redacted_pip_output(cfg, dist, admin, monkeypatch):
    def failing(args, **_):
        return subprocess.CompletedProcess(args, 1, "", "ERROR: index https://u:hunter2secret@pypi.example failed")

    monkeypatch.setattr(subprocess, "run", failing)
    with app_for(cfg, dist, console_allow_install=True) as c:
        r = c.post(f"{BASE}/modules/install", json={"extra": "presidio"}, headers=admin)
    assert r.status_code == 503 and "pip failed" in r.json()["detail"] and "hunter2secret" not in r.text


def test_guardrails_change_live_and_can_be_tried(cfg, dist, admin, auth):
    sample = "mail jane.doe@example.com, key AKIAIOSFODNN7EXAMPLE"
    with app_for(cfg, dist) as c:
        view = c.get(f"{BASE}/guardrails", headers=admin).json()
        assert view["active"] == ["secrets-redaction", "prompt-injection-scan"]
        assert {"secrets-redaction", "pii-redaction", "presidio-pii"} <= {g["name"] for g in view["available"]}
        tried = c.post(f"{BASE}/guardrails/try", json={"text": sample}, headers=admin).json()
        assert "jane.doe@example.com" in tried["text"] and tried["flags"] == ["secret_redacted"]
        chain = ["secrets-redaction", "pii-redaction"]
        assert c.put(f"{BASE}/guardrails", json={"guardrails": chain}, headers=admin).json()["active"] == chain
        tried = c.post(f"{BASE}/guardrails/try", json={"text": sample}, headers=admin).json()
        assert "jane.doe@example.com" not in tried["text"] and "pii_redacted" in tried["flags"]
        bad = c.put(f"{BASE}/guardrails", json={"guardrails": ["no-such-guardrail"]}, headers=admin)
        assert bad.status_code == 400
        engineer = auth("dev-assistant", groups=["engineering"])
        assert c.put(f"{BASE}/guardrails", json={"guardrails": []}, headers=engineer).status_code == 403


def test_console_actions_are_audited_without_content(cfg, dist, admin):
    with app_for(cfg, dist) as c:
        c.post(f"{BASE}/guardrails/try", json={"text": "my secret merger plan"}, headers=admin)
        c.get(f"{BASE}/modules", headers={"Authorization": admin["Authorization"]})
    log = Path(cfg.audit).read_text()
    ops = [json.loads(line)["op"] for line in log.splitlines()]
    assert "console_try_guardrails" in ops and "console_modules" in ops
    assert "merger plan" not in log


def test_a_missing_build_does_not_stop_the_server(cfg, tmp_path, admin):
    with app_for(cfg, tmp_path / "not-built") as c:
        assert c.get("/console/").status_code != 200
        assert c.get(f"{BASE}/modules", headers=admin).status_code == 200
