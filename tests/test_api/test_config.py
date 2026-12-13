# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Context Gateway runs with no configuration file: built-in defaults, spaces created later in the console."""
from dataclasses import replace
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from contextgw.core import config
from contextgw.gateway.main import build_app
from contextgw.guardrails import identity
from contextgw.providers.sql import scratch

from ..conftest import DSN, QDRANT


def test_no_file_means_the_built_in_defaults(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    cfg = config.load()
    assert cfg.spaces == {} and cfg.console_enabled
    jwks = tmp_path / ".contextgw" / "jwks.json"
    assert (cfg.issuer, cfg.audience, Path(cfg.jwks)) == ("contextgw", "cx", jwks)


def test_a_missing_named_file_is_an_error(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    with pytest.raises(config.ConfigError, match="cannot read missing.yaml"):
        config.load("missing.yaml")


def test_a_file_without_identity_or_spaces_still_loads(tmp_path):
    (tmp_path / "values.yaml").write_text("limits:\n  rate_per_minute: 5\n")
    cfg = config.load(tmp_path / "values.yaml")
    assert cfg.spaces == {} and cfg.rate_per_minute == 5 and cfg.issuer == "contextgw"


def test_the_default_gateway_serves_admins_and_agents(tmp_path, monkeypatch, needs_services):
    monkeypatch.chdir(tmp_path)
    cfg = config.load()
    identity.ensure_dev_keys(Path(cfg.jwks).parent)
    keys = Path(cfg.jwks).parent
    admin = identity.mint(keys, "ops", role="admin", aud=cfg.audience, iss=cfg.issuer)
    agent = identity.mint(keys, "bot", aud=cfg.audience, iss=cfg.issuer)
    with scratch(replace(cfg, dsn=DSN, qdrant_url=QDRANT)) as cfg, TestClient(build_app(cfg)) as c:
        assert c.get("/cx/v1/admin/status", headers={"Authorization": f"Bearer {admin}"}).status_code == 200
        spaces = c.get("/cx/v1/spaces", headers={"Authorization": f"Bearer {agent}"})
        assert spaces.status_code == 200 and spaces.json()["spaces"] == []


def test_environment_overrides_storage_and_data_paths(tmp_path, monkeypatch):
    (tmp_path / "values.yaml").write_text("storage:\n  dsn: postgresql://file/db\n  audit: .cx/audit.jsonl\n"
                                      "console:\n  allow_install: env:ALLOW\n")
    monkeypatch.setenv("DB_DSN", "postgresql://env/db")
    monkeypatch.setenv("QDRANT_URL", "http://qdrant:6333")
    monkeypatch.setenv("DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("ALLOW", "true")
    cfg = config.load(tmp_path / "values.yaml")
    assert (cfg.dsn, cfg.qdrant_url) == ("postgresql://env/db", "http://qdrant:6333")
    assert cfg.qdrant_collection == "contextgw"
    assert Path(cfg.audit) == tmp_path / "data" / "audit.jsonl" and cfg.console_allow_install is True
    monkeypatch.setenv("ALLOW", "false")
    assert config.load(tmp_path / "values.yaml").console_allow_install is False


def test_the_image_services_come_from_the_environment(tmp_path, monkeypatch):
    for name, value in {"VALKEY_URL": "valkey://v:6379", "NATS_URL": "nats://n:4222", "OTLP_ENDPOINT": "http://o:4318",
                        "OPA_URL": "http://opa:8181/v1/data/contextgw/allow"}.items():
        monkeypatch.setenv(name, value)
    (tmp_path / "values.yaml").write_text("events:\n  nats: nats://mine:4222\n")
    cfg = config.load(tmp_path / "values.yaml")
    assert (cfg.rate_store, cfg.cache_store, cfg.otlp_endpoint) == ("valkey://v:6379", "valkey://v:6379", "http://o:4318")
    assert cfg.policy == {"type": "opa", "url": "http://opa:8181/v1/data/contextgw/allow"} and cfg.nats == "nats://mine:4222"


def test_without_the_image_services_their_features_stay_off(tmp_path, monkeypatch):
    for name in ("VALKEY_URL", "NATS_URL", "OTLP_ENDPOINT", "OPA_URL"):
        monkeypatch.delenv(name, raising=False)
    (tmp_path / "values.yaml").write_text("policy: grants\n")
    cfg = config.load(tmp_path / "values.yaml")
    assert (cfg.rate_store, cfg.cache_store, cfg.nats, cfg.otlp_endpoint) == (None, None, None, None)
    assert cfg.policy == "grants"
    assert (cfg.embedder, cfg.reranker, cfg.tokenizer, cfg.sync_interval) == ("auto", "auto", "auto", 300)
    assert cfg.guardrails == list(config.GUARDRAILS) and cfg.memory_on_flag == "reject" and cfg.console_enabled


def test_relative_paths_fall_back_to_the_working_directory(tmp_path, monkeypatch):
    app, mounted = tmp_path / "app", tmp_path / "config"
    (app / "console" / "dist").mkdir(parents=True)
    (mounted / "knowledge").mkdir(parents=True)
    (mounted / "values.yaml").write_text("spaces:\n  docs:\n    read: ['*']\n    path: knowledge\n")
    monkeypatch.chdir(app)
    cfg = config.load(mounted / "values.yaml")
    assert Path(cfg.console_path) == app / "console" / "dist"
    assert Path(cfg.spaces["docs"].path) == mounted / "knowledge"
    assert Path(cfg.golden) == mounted / "examples" / "eval" / "golden.yaml"


def test_the_admin_setting_is_refused_with_what_replaces_it(tmp_path):
    (tmp_path / "values.yaml").write_text("admin: [group:admins]\n")
    with pytest.raises(config.ConfigError, match="no longer a setting"):
        config.load(tmp_path / "values.yaml")
