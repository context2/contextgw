# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Context Gateway runs with no configuration file: built-in defaults, spaces created later in the console."""
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from cx.core import config
from cx.gateway.main import build_app
from cx.guardrails import identity


def test_no_file_means_the_built_in_defaults(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    cfg = config.load()
    assert cfg.spaces == {} and cfg.admin == ["group:cx-admins"] and cfg.console_enabled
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
    admin = identity.mint(keys, "ops", groups=["cx-admins"], aud=cfg.audience, iss=cfg.issuer)
    agent = identity.mint(keys, "bot", aud=cfg.audience, iss=cfg.issuer)
    with TestClient(build_app(cfg)) as c:
        assert c.get("/cx/v1/admin/status", headers={"Authorization": f"Bearer {admin}"}).status_code == 200
        spaces = c.get("/cx/v1/spaces", headers={"Authorization": f"Bearer {agent}"})
        assert spaces.status_code == 200 and spaces.json()["spaces"] == []
