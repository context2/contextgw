# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Marketplace module lifecycle on a gateway: installing from a lock, refusing clashes and other platforms, updating,
uninstalling only what nothing uses, blocking modules this gateway does not fit, and `cx module` on the command line."""
import hashlib
import json
import subprocess
from dataclasses import replace
from types import SimpleNamespace

import pytest
from typer.testing import CliRunner

from contextgw.core import plugins
from contextgw.core.model import ContextgwError
from contextgw.extensions import marketplace as market
from contextgw.main import app

WHEEL = b"PK module"
SHA = hashlib.sha256(WHEEL).hexdigest()


@pytest.fixture
def env(cfg, monkeypatch, tmp_path):
    """A gateway with a marketplace that publishes notion 0.1.0 and 0.2.0, and pip recorded rather than run."""
    entry = {"file": "files/contextgw_module_notion-{}-py3-none-any.whl", "sha256": SHA, "requires": [],
             "requires_contextgw": ">=0.0.1", "lock": ["httpx-extra==1.0 --hash=sha256:" + "b" * 64], "platforms": []}
    published = {"notion": {"versions": {v: {**entry, "file": entry["file"].format(v)} for v in ("0.1.0", "0.2.0")}}}
    monkeypatch.setattr(market, "published", lambda cfg: published)
    monkeypatch.setattr(market.resilience, "request", lambda method, url, **_: SimpleNamespace(content=WHEEL))
    monkeypatch.setattr(market, "STATE", tmp_path / "modules.json")
    monkeypatch.setattr(market, "loadable", lambda name: True)  # pip is not run, so nothing is really importable
    calls = []
    monkeypatch.setattr(subprocess, "run",
                        lambda args, **_: calls.append(args) or subprocess.CompletedProcess(args, 0))
    cfg = replace(cfg, console_marketplace="https://modules.example.com", console_marketplace_key="pem")
    return SimpleNamespace(cfg=cfg, published=published, calls=calls, state=tmp_path / "modules.json")


def test_a_lock_for_other_platforms_is_refused(env):
    env.published["notion"]["versions"]["0.2.0"]["platforms"] = ['sys_platform == "plan9"']
    with pytest.raises(ContextgwError, match="locked for other platforms"):
        market.install(env.cfg, "notion")
    assert env.calls == []


def test_a_pin_another_module_holds_at_another_version_is_shared(env):
    theirs = "httpx-extra==2.0 --hash=sha256:" + "c" * 64
    env.state.write_text(json.dumps({"slack": {"version": "0.1.0", "lock": [theirs]}}))
    assert market.install(env.cfg, "notion")["version"] == "0.2.0"
    assert env.calls[0][3] == "install" and env.calls[1][3] == "check"  # shared, then checked
    assert json.loads(env.state.read_text())["notion"]["lock"] == [theirs]


def test_a_shared_pin_that_breaks_a_module_is_undone_and_explained(env, monkeypatch):
    env.state.write_text(json.dumps({"slack": {"version": "0.1.0", "lock": ["httpx-extra==2.0 --hash=sha256:x"]}}))
    broken = "contextgw-module-notion 0.2.0 has requirement httpx-extra<2, but you have httpx-extra 2.0.\n"

    def run(args, **_):
        env.calls.append(args)
        checking = args[3] == "check"
        return subprocess.CompletedProcess(args, int(checking), stdout=broken if checking else "")
    monkeypatch.setattr(subprocess, "run", run)
    with pytest.raises(ContextgwError, match="cannot share httpx-extra"):
        market.install(env.cfg, "notion")
    assert env.calls[-1][3:5] == ["uninstall", "-y"] and "notion" not in json.loads(env.state.read_text() or "{}")


def test_pins_for_another_platform_do_not_clash(env):
    elsewhere = 'httpx-extra==2.0 ; sys_platform == "plan9" --hash=sha256:x'
    env.state.write_text(json.dumps({"slack": {"version": "0.1.0", "lock": [elsewhere]}}))
    assert market.install(env.cfg, "notion")["version"] == "0.2.0"


def test_an_install_the_gateway_cannot_load_is_an_error_not_a_success(env, monkeypatch):
    monkeypatch.setattr(market, "loadable", lambda name: False)
    with pytest.raises(ContextgwError, match="cannot be loaded"):
        market.install(env.cfg, "notion")


def test_update_installs_only_a_newer_fitting_version(env, monkeypatch):
    monkeypatch.setattr(market, "installed_version", lambda name: "0.2.0")
    assert market.update(env.cfg, "notion")["updated"] is False and env.calls == []
    monkeypatch.setattr(market, "installed_version", lambda name: "0.1.0")
    assert market.update(env.cfg, "notion")["version"] == "0.2.0" and env.calls[0][3] == "install"
    monkeypatch.setattr(market, "installed_version", lambda name: None)
    with pytest.raises(ContextgwError, match="not installed"):
        market.update(env.cfg, "notion")


def test_an_updated_code_module_is_imported_again(env, monkeypatch):
    import sys
    monkeypatch.setitem(sys.modules, "modules.notion", object())
    assert market.install(env.cfg, "notion")["restart_required"] is False
    assert "modules.notion" not in sys.modules  # the next load imports the new code


def test_uninstall_is_refused_while_a_space_uses_the_module(env, monkeypatch):
    monkeypatch.setattr(market, "installed_version", lambda name: "0.1.0")
    spaces = {**env.cfg.spaces, "company": replace(env.cfg.spaces["company"], connectors=[{"type": "notion"}])}
    with pytest.raises(ContextgwError, match="in use: space company"):
        market.uninstall(replace(env.cfg, spaces=spaces), "notion")
    assert env.calls == []


def test_uninstall_removes_only_packages_nothing_else_needs(env, monkeypatch):
    monkeypatch.setattr(market, "installed_version", lambda name: "0.1.0")
    monkeypatch.setattr(market, "_has", lambda name: True)
    monkeypatch.setattr(market, "core_packages", lambda: {"httpx", "contextgw"})
    env.state.write_text(json.dumps({
        "notion": {"version": "0.1.0", "lock": ["only-notion==1 --hash=sha256:a", "shared==1 --hash=sha256:b",
                                                 "httpx==0.28 --hash=sha256:c"]},
        "slack": {"version": "0.1.0", "lock": ["shared==1 --hash=sha256:b"]}}))
    done = market.uninstall(env.cfg, "notion")
    assert done["removed"] == ["contextgw-module-notion", "only-notion"]  # never shared, never the gateway's own
    assert env.calls[-1][3:] == ["uninstall", "-y", "contextgw-module-notion", "only-notion"]
    assert list(json.loads(env.state.read_text())) == ["slack"]


def test_the_gateways_own_packages_are_known():
    found = market.core_packages()
    assert {"contextgw", "httpx", "fastapi", "pyjwt"} <= found and "jsonpath-ng" not in found


def test_modules_this_gateway_does_not_fit_are_blocked(monkeypatch):
    def module(name, needs):
        manifest = json.dumps({"requires_contextgw": needs})
        return SimpleNamespace(metadata={"Name": f"contextgw-module-{name}"}, version="0.1.0",
                               read_text=lambda f: manifest if f == "contextgw-module.json" else None)

    monkeypatch.setattr(plugins, "BLOCKED", {})
    with monkeypatch.context() as only_here:  # entry point lookups read the real distributions
        only_here.setattr(market.importlib.metadata, "distributions", lambda: [
            module("notion", ">=99"), module("slack", ">=0.0.1"), SimpleNamespace(metadata={"Name": "httpx"})])
        blocked = market.verify()
    assert list(blocked) == ["notion"] and "needs Context Gateway >=99" in blocked["notion"]
    with pytest.raises(plugins.NotInstalled, match="'notion' module, which needs Context Gateway >=99"):
        plugins.load("connector", {"type": "notion", "token": "t"})
    assert plugins.load("connector", {"type": "slack", "channels": [], "token": "t"}).name == "slack"


def test_plugins_from_modules_contextgw_does_not_know_load_through_entry_points(monkeypatch):
    found = [SimpleNamespace(value="contextgw.providers.files:FilesConnector")]
    monkeypatch.setattr(plugins.importlib.metadata, "entry_points",
                        lambda group, name: found if (group, name) == ("contextgw.plugins", "connector.box") else [])
    assert type(plugins.load("connector", {"type": "box", "path": "."})).__name__ == "FilesConnector"
    with pytest.raises(ValueError, match="install a module that provides it"):
        plugins.load("connector", {"type": "dropbox"})


def test_marketplace_toml_is_the_one_description_of_every_module():
    assert plugins.MARKETPLACE[("connector", "google-drive")] == "google-drive"
    assert plugins.MARKETPLACE[("embedder", "onnx")] == "onnx"
    assert market.probe("google-drive") == "modules.google_drive" and market.probe("onnx") == "onnxruntime"
    assert all({"version", "title", "description", "provides"} <= set(m) for m in plugins.MODULES.values())


def test_the_command_line_lists_installs_and_reports_errors(monkeypatch, tmp_path):
    runner = CliRunner()
    listed = runner.invoke(app, ["module", "list"])
    assert listed.exit_code == 0 and listed.stdout.startswith("MODULE") and "sharepoint" in listed.stdout
    refused = runner.invoke(app, ["module", "install", "sharepoint"], env={"MARKETPLACE_URL": ""})
    assert refused.exit_code == 1 and "only from a marketplace" in refused.output
    monkeypatch.setattr(market, "install", lambda cfg, name, version: {"extra": name, "version": version,
                                                                       "marketplace": cfg.console_marketplace,
                                                                       "key": cfg.console_marketplace_key})
    key = tmp_path / "market.pub"
    key.write_text("PEM")
    done = runner.invoke(app, ["module", "install", "s3", "--version", "0.1.0", "--marketplace", "https://m",
                               "--key", str(key)])
    assert done.exit_code == 0 and json.loads(done.stdout) == {"extra": "s3", "version": "0.1.0",
                                                                "marketplace": "https://m", "key": "PEM"}
