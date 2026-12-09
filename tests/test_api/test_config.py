# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Context Gateway runs with no configuration file: built-in defaults, spaces created later in the console."""
from dataclasses import replace
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from cx.core import config
from cx.gateway.main import build_app
from cx.guardrails import identity
from cx.providers.sql import scratch

from ..conftest import DSN, QDRANT


def test_no_file_means_the_built_in_defaults(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    cfg = config.load()
    assert cfg.spaces == {} and cfg.admin == ["group:admins"] and cfg.console_enabled
    assert (cfg.issuer, cfg.audience, Path(cfg.jwks)) == ("https://dev.local", "cx", tmp_path / ".cx" / "jwks.json")


def test_a_missing_named_file_is_an_error(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    with pytest.raises(FileNotFoundError):
        config.load("missing.yaml")


def test_a_file_without_identity_or_spaces_still_loads(tmp_path):
    (tmp_path / "cx.yaml").write_text("limits:\n  rate_per_minute: 5\n")
    cfg = config.load(tmp_path / "cx.yaml")
    assert cfg.spaces == {} and cfg.rate_per_minute == 5 and cfg.issuer == "https://dev.local"


def test_the_default_gateway_serves_admins_and_agents(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    cfg = config.load()
    identity.ensure_dev_keys(Path(cfg.jwks).parent)
    keys = Path(cfg.jwks).parent
    admin = identity.mint(keys, "ops", groups=["admins"], aud=cfg.audience, iss=cfg.issuer)
    agent = identity.mint(keys, "bot", aud=cfg.audience, iss=cfg.issuer)
    with scratch(replace(cfg, dsn=DSN, qdrant_url=QDRANT)) as cfg, TestClient(build_app(cfg)) as c:
        assert c.get("/cx/v1/admin/status", headers={"Authorization": f"Bearer {admin}"}).status_code == 200
        spaces = c.get("/cx/v1/spaces", headers={"Authorization": f"Bearer {agent}"})
        assert spaces.status_code == 200 and spaces.json()["spaces"] == []


def test_environment_overrides_storage_and_data_paths(tmp_path, monkeypatch):
    (tmp_path / "cx.yaml").write_text("storage:\n  dsn: postgresql://file/db\n  audit: .cx/audit.jsonl\n"
                                      "console:\n  allow_install: env:ALLOW\n")
    monkeypatch.setenv("DB_DSN", "postgresql://env/db")
    monkeypatch.setenv("QDRANT_URL", "http://qdrant:6333")
    monkeypatch.setenv("DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("ALLOW", "true")
    monkeypatch.setenv("MARKETPLACE_URL", "https://modules.example.com")
    monkeypatch.setenv("MARKETPLACE_PUBLIC_KEY", "-----BEGIN PUBLIC KEY-----")
    cfg = config.load(tmp_path / "cx.yaml")
    assert cfg.console_marketplace == "https://modules.example.com"
    assert cfg.console_marketplace_key == "-----BEGIN PUBLIC KEY-----"
    assert (cfg.dsn, cfg.qdrant_url) == ("postgresql://env/db", "http://qdrant:6333")
    assert cfg.qdrant_collection == "contextgw"
    assert Path(cfg.audit) == tmp_path / "data" / "audit.jsonl" and cfg.console_allow_install is True
    monkeypatch.setenv("ALLOW", "false")
    assert config.load(tmp_path / "cx.yaml").console_allow_install is False
