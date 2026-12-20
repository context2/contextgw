# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Signing keys: several at once, rotated and retired without a restart, and published for the AI gateways."""
import json
import os
import time
from pathlib import Path

import jwt
import pytest
from fastapi.testclient import TestClient
from typer.testing import CliRunner

from contextgw.core import config
from contextgw.core.model import ContextgwError
from contextgw.gateway.main import build_app
from contextgw.guardrails.identity import authenticate
from contextgw.main import app as cx
from contextgw.providers import keys

from ..test_api import test_console

dist = test_console.dist  # the fixture it uses


def folder(cfg) -> Path:
    return Path(cfg.jwks).parent


def kid_of(token: str) -> str:
    return jwt.get_unverified_header(token)["kid"]


def test_a_new_key_set_is_one_key_that_signs(cfg):
    [only] = keys.listed(folder(cfg))
    assert only["kid"] == "dev" and only["signing"] is True and only["age_days"] == 0
    assert keys.state(folder(cfg)) == "ok"


def test_rotating_adds_a_key_that_signs_while_the_old_one_still_verifies(cfg, token):
    before = token("dev-assistant", signed=True)
    new = keys.rotate(folder(cfg))
    after = token("dev-assistant", signed=True)
    assert kid_of(before) == "dev" and kid_of(after) == new != "dev"
    assert authenticate(f"Bearer {before}", cfg).agent == "dev-assistant"  # the earlier key still verifies
    assert authenticate(f"Bearer {after}", cfg).agent == "dev-assistant"
    assert [k["kid"] for k in keys.listed(folder(cfg))] == [new, "dev"]
    assert {k["kid"] for k in keys.public(folder(cfg))["keys"]} == {"dev", new}


def test_retiring_a_key_stops_its_tokens_and_the_signer_cannot_be_retired(cfg, token):
    old = token("dev-assistant", signed=True)
    new = keys.rotate(folder(cfg))
    with pytest.raises(ValueError, match="rotate first"):
        keys.retire(folder(cfg), new)
    with pytest.raises(ValueError, match="no key"):
        keys.retire(folder(cfg), "nothing")
    keys.retire(folder(cfg), "dev")
    assert not (folder(cfg) / "private.pem").exists()
    assert authenticate(f"Bearer {token('dev-assistant', signed=True)}", cfg).agent == "dev-assistant"
    with pytest.raises(ContextgwError):
        authenticate(f"Bearer {old}", cfg)


def test_the_running_gateway_picks_up_a_rotation_without_a_restart(cfg, token, dist):
    from dataclasses import replace

    from ..test_api.test_console import app_for
    with app_for(replace(cfg), dist) as c:
        assert c.get("/cx/v1/capabilities", headers={"Authorization": f"Bearer {token('dev-assistant', signed=True)}"}
                     ).status_code == 200
        keys.rotate(folder(cfg))
        fresh = token("dev-assistant", signed=True)
        assert c.get("/cx/v1/capabilities", headers={"Authorization": f"Bearer {fresh}"}).status_code == 200


def test_the_public_keys_are_published_for_the_gateways_in_front(cfg):
    keys.rotate(folder(cfg))
    with TestClient(build_app(cfg)) as c:
        r = c.get("/.well-known/jwks.json")
        assert r.status_code == 200 and "max-age" in r.headers["cache-control"]
        assert len(r.json()["keys"]) == 2 and all("d" not in k for k in r.json()["keys"])  # never a private half
        assert {k["kid"] for k in r.json()["keys"]} == {k["kid"] for k in keys.listed(folder(cfg))}


def test_an_old_signing_key_shows_in_health(cfg):
    meta = json.loads((folder(cfg) / "keys.json").read_text()) if (folder(cfg) / "keys.json").exists() else None
    assert meta is None  # a set made before rotation has no metadata: its age is its file's
    old = time.time() - 400 * 86400
    os.utime(folder(cfg) / "private.pem", (old, old))
    assert keys.state(folder(cfg)).startswith("old (400 days)")
    with TestClient(build_app(cfg)) as c:
        assert c.get("/cx/v1/health").json()["components"]["signing key"].startswith("old")
    keys.rotate(folder(cfg))
    assert keys.state(folder(cfg)) == "ok"


def run(cfg, *args):
    path = folder(cfg).parent / "values.yaml"
    path.write_text(f"storage: {{audit: {cfg.audit}}}\n")
    return CliRunner().invoke(cx, ["--config", str(path), "keys", *args], env={"DATA_DIR": str(folder(cfg))})


def test_the_cli_lists_rotates_retires_and_audits(cfg, token):
    assert "dev" in run(cfg, "list").output and "signs new tokens" in run(cfg, "list").output
    rotated = run(cfg, "rotate")
    assert rotated.exit_code == 0 and "signs new tokens" in rotated.output
    new = keys.listed(folder(cfg))[0]["kid"]
    assert run(cfg, "retire", new).exit_code != 0  # the signer
    token("dev-assistant", signed=True)
    live = json.loads((folder(cfg) / "tokens.json").read_text())
    assert any(e.get("kid") == new for e in live.values())  # recorded, so retiring can count them
    done = run(cfg, "retire", "dev")
    assert done.exit_code == 0 and "retired dev" in done.output
    ops = [json.loads(line)["op"] for line in Path(cfg.audit).read_text().splitlines()]
    assert ops[-2:] == ["key_rotate", "key_retire"]


def test_retiring_a_key_that_signs_live_tokens_needs_force(cfg, token):
    issued = token("dev-assistant", signed=True)  # signed by dev
    keys.rotate(folder(cfg))
    refused = run(cfg, "retire", "dev")
    assert refused.exit_code != 0 and "1 live tokens were signed with dev" in refused.output
    forced = run(cfg, "retire", "dev", "--force")
    assert forced.exit_code == 0 and "1 live tokens stopped verifying" in forced.output
    with pytest.raises(ContextgwError):
        authenticate(f"Bearer {issued}", cfg)


def test_the_config_loads_without_a_keys_file(cfg):
    assert config.load("{}").jwks.endswith("jwks.json")
