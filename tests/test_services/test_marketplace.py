# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Marketplace module builds: reproducible wheels whose dependencies are an extra's requirements."""
import importlib.util
import json
import zipfile

import pytest

from ..conftest import ROOT


@pytest.fixture
def modules(tmp_path, monkeypatch):
    spec = importlib.util.spec_from_file_location("contextgw_modules_script", ROOT / "scripts" / "modules.py")
    script = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(script)
    monkeypatch.setattr(script, "OUT", tmp_path / "modules")
    return script


def test_builds_are_reproducible_and_carry_the_extras_requirements(modules):
    first = modules.build()
    again = modules.build()
    assert [m["sha256"] for m in first] == [m["sha256"] for m in again]
    vector = next(m for m in first if m["name"] == "vector")
    with zipfile.ZipFile(modules.OUT / vector["file"]) as zf:
        metadata = zf.read(f"contextgw_module_vector-{vector['version']}.dist-info/METADATA").decode()
        manifest = json.loads(zf.read(f"contextgw_module_vector-{vector['version']}.dist-info/contextgw-module.json"))
    assert "Name: contextgw-module-vector" in metadata and "Requires-Dist: sentence-transformers>=3" in metadata
    assert manifest["requires_contextgw"] == vector["requires_contextgw"]


def test_nested_extras_expand_to_their_own_requirements(modules):
    extras = {"vector": ["numpy>=1"], "train": ["contextgw[vector]", "datasets>=2"]}
    assert modules.requirements("train", extras) == ["numpy>=1", "datasets>=2"]
    with pytest.raises(SystemExit):
        modules.requirements("a", {"a": ["contextgw[b]"], "b": ["contextgw[a]"]})


@pytest.fixture
def acme(modules, tmp_path, monkeypatch):
    """A module that carries connector code, added to a copy of the catalogue (the gateway's own are built in)."""
    code = tmp_path / "code"
    code.mkdir()
    (code / "acme.py").write_text("class AcmeConnector:\n    name = 'acme'\n")
    catalog = tmp_path / "marketplace.toml"
    catalog.write_text(modules.CATALOG.read_text() + '''
[modules.acme]
version = "0.1.0"
title = "Acme"
description = "Acme records."
provides = { "connector:acme" = "AcmeConnector", "connector:acme-more" = "AcmeMore" }
''')
    monkeypatch.setattr(modules, "CATALOG", catalog)
    monkeypatch.setattr(modules, "CODE", code)
    monkeypatch.setattr(modules, "BUILDS", tmp_path / "builds.json")
    return modules


def test_a_module_can_carry_code_and_contextgw_does_not(acme):
    built = {m["name"]: m for m in acme.build()}
    assert built["acme"]["code"] == ["modules/acme.py"] and built["acme"]["requires"] == []
    with zipfile.ZipFile(acme.OUT / built["acme"]["file"]) as zf:
        assert "class AcmeConnector" in zf.read("modules/acme.py").decode()
        metadata = zf.read(f"contextgw_module_acme-{built['acme']['version']}.dist-info/METADATA").decode()
    assert "Requires-Dist" not in metadata  # never `contextgw` itself, which pip could fetch from PyPI
    assert built["vector"]["code"] == []
    assert not [name for name, m in built.items() if name != "acme" and m["code"]]  # every connector is built in


def test_every_built_version_is_recorded_so_a_forgotten_bump_fails(modules):
    built = modules.build()  # raises when content changed under a recorded version
    recorded = modules.recorded()
    assert all(recorded[m["name"]][m["version"]] == m["sha256"] for m in built), \
        "a new module version is not in modules/marketplace-builds.json: run `python scripts/modules.py build`"
    changed = [{**built[0], "sha256": "0" * 64}]
    assert modules.check(changed) == [f"{built[0]['name']} {built[0]['version']}"]


def test_code_modules_describe_themselves_and_register_entry_points(acme):
    built = {m["name"]: m for m in acme.build()}
    with zipfile.ZipFile(acme.OUT / built["acme"]["file"]) as zf:
        info = f"contextgw_module_acme-{built['acme']['version']}.dist-info"
        manifest = json.loads(zf.read(f"{info}/contextgw-module.json"))
        points = zf.read(f"{info}/entry_points.txt").decode()
    assert manifest["title"] == "Acme" and manifest["provides"]["connector:acme-more"] == "AcmeMore"
    assert points.splitlines() == ["[contextgw.plugins]", "connector.acme = modules.acme:AcmeConnector",
                                   "connector.acme-more = modules.acme:AcmeMore"]
    with zipfile.ZipFile(acme.OUT / built["onnx"]["file"]) as zf:
        assert not any(n.endswith("entry_points.txt") for n in zf.namelist())  # its plugins' code is in contextgw


PLATFORMS = [{"platform": "linux", "python": "3.13", "marker": "L"}, {"platform": "mac", "python": "3.13",
                                                                       "marker": "M"}]


def test_a_lock_pins_every_dependency_with_hashes_but_never_the_gateways_own(modules):
    def resolver(requirements, platform, python):
        found = {"httpx": "0.28.1", "fastapi": "0.120.0"}  # contextgw's own
        if "pypdfium2>=4" in requirements:
            found |= {"pypdfium2": "5.15.2" if platform == "linux" else "5.9.0", "lxml": "6.2.1"}
        return found

    locked = modules.lock(["pypdfium2>=4"], PLATFORMS, resolver, lambda package, version: [package[0] * 64])
    assert locked["platforms"] == ["L", "M"]
    assert locked["lock"] == [
        "lxml==6.2.1 --hash=sha256:" + "l" * 64,
        "pypdfium2==5.15.2 ; (L) --hash=sha256:" + "p" * 64,
        "pypdfium2==5.9.0 ; (M) --hash=sha256:" + "p" * 64]
    assert modules.lock([], PLATFORMS) == {"lock": [], "platforms": ["L", "M"]}


def test_a_lock_is_refused_when_the_module_needs_another_version_of_the_gateways_own(modules):
    def resolver(requirements, platform, python):
        found = {"httpx": "0.28.1", "typer": "0.29.3"}
        if "docling>=2" in requirements:
            found |= {"docling": "2.158.0", "typer": "0.27.3"}
        return found

    with pytest.raises(SystemExit, match="typer 0.27.3, but the gateway resolves 0.29.3"):
        modules.lock(["docling>=2"], PLATFORMS, resolver, lambda package, version: ["0" * 64])


def pinned_first(requires):
    return dict.fromkeys(requires, "1")


def test_platforms_expand_to_every_tag_they_accept(modules):
    linux = modules.tags("manylinux_2_28_x86_64")
    assert linux[0] == "manylinux_2_28_x86_64" and "manylinux_2_17_x86_64" in linux
    assert linux[-1] == "manylinux2014_x86_64"
    mac = modules.tags("macosx_14_0_arm64")
    assert {"macosx_14_0_arm64", "macosx_11_0_arm64", "macosx_11_0_universal2", "macosx_10_9_universal2"} <= set(mac)
    assert not any(t.endswith("x86_64") for t in mac) and modules.tags("win_amd64") == ["win_amd64"]


def test_the_image_bundles_every_module_it_can_lock(modules, tmp_path, monkeypatch):

    from contextgw.extensions import marketplace as market

    calls = []

    def locker(requires, platforms):
        calls.append(requires)
        if len(calls) == 1:
            raise SystemExit("no wheel for this Python")
        assert platforms and all("linux" in p["marker"] for p in platforms)
        return {"lock": [], "platforms": [p["marker"] for p in platforms]}

    index = modules.bundle(str(tmp_path / "bundle"), locker=locker)
    first = next(iter(modules.catalog()["modules"]))
    assert first not in index["modules"] and len(index["modules"]) == len(calls) - 1 and "expires" in index
    entry = next(iter(index["modules"].values()))["versions"]
    entry = next(iter(entry.values()))
    assert (tmp_path / "bundle" / entry["file"]).exists()
    monkeypatch.setattr(market, "BUNDLED", tmp_path / "bundle")
    monkeypatch.setattr(market, "_index", {})
    assert market.available() and market.published() == index["modules"]
