# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""A module installed on a fresh data volume is importable at once, without restarting the gateway."""
import importlib
import pathlib
import site
import sys

import pytest

from contextgw.extensions import marketplace


@pytest.fixture
def fresh_volume(monkeypatch, tmp_path):
    """A user base that does not exist yet, as /data/python is on a new volume."""
    base = tmp_path / "data" / "python"
    monkeypatch.setenv("PYTHONUSERBASE", str(base))
    monkeypatch.setattr(site, "ENABLE_USER_SITE", True)
    monkeypatch.setattr(site, "USER_BASE", None)
    monkeypatch.setattr(site, "USER_SITE", None)
    monkeypatch.setattr(sys, "path", list(sys.path))
    yield base
    sys.modules.pop("cxprobe", None)


def test_the_modules_folder_is_made_and_searched_before_the_first_install(fresh_volume):
    folder = site.getusersitepackages()
    assert not fresh_volume.exists() and folder not in sys.path
    marketplace.ensure_path()
    assert fresh_volume.exists() and folder in sys.path
    (pathlib.Path(folder) / "cxprobe.py").write_text("VALUE = 7\n")  # what pip installs
    importlib.invalidate_caches()
    assert importlib.import_module("cxprobe").VALUE == 7


def test_ensure_path_does_nothing_without_a_user_base(monkeypatch, tmp_path):
    monkeypatch.delenv("PYTHONUSERBASE", raising=False)
    monkeypatch.setattr(sys, "path", list(sys.path))
    before = list(sys.path)
    marketplace.ensure_path()
    assert sys.path == before


def test_the_old_record_name_is_moved_to_the_new_one(monkeypatch, tmp_path):
    monkeypatch.setattr(marketplace, "STATE", tmp_path / "modules.json")
    (tmp_path / "cx-modules.json").write_text('{"github": {"version": "0.1.0", "lock": []}}')
    marketplace.migrate_state()
    assert marketplace.state()["github"]["version"] == "0.1.0" and not (tmp_path / "cx-modules.json").exists()
    (tmp_path / "cx-modules.json").write_text("{}")  # restored from a bucket that still holds the old name
    marketplace.migrate_state()
    assert marketplace.state()["github"]["version"] == "0.1.0" and not (tmp_path / "cx-modules.json").exists()


def test_the_record_of_installed_modules_is_written_into_a_new_folder(monkeypatch, tmp_path):
    monkeypatch.setattr(marketplace, "STATE", tmp_path / "data" / "python" / "modules.json")
    marketplace._save({"github": {"version": "0.1.0", "lock": []}})
    assert marketplace.state()["github"]["version"] == "0.1.0"


def test_importing_the_marketplace_touches_no_folder(fresh_volume, monkeypatch):
    monkeypatch.setattr(marketplace, "STATE", marketplace.STATE)  # put back after the reload reads the new user base
    importlib.reload(marketplace)  # what starting the gateway runs
    assert not fresh_volume.exists() and site.getusersitepackages() not in sys.path


def test_the_old_record_is_moved_when_modules_are_verified(monkeypatch, tmp_path):
    monkeypatch.setattr(marketplace, "STATE", tmp_path / "modules.json")
    monkeypatch.setattr(marketplace.plugins, "BLOCKED", {})
    (tmp_path / "cx-modules.json").write_text('{"github": {"version": "0.1.0", "lock": []}}')
    marketplace.verify()
    assert marketplace.state()["github"]["version"] == "0.1.0" and not (tmp_path / "cx-modules.json").exists()
