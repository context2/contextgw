# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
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


def test_the_pep503_index_links_each_wheel_with_its_sha256(modules):
    index = {"modules": {"vector": {"versions": {"0.1.0": {"file": "files/w.whl", "sha256": "ab" * 32}}}}}
    pages = modules._simple(index)
    assert 'href="contextgw-module-vector/"' in pages["simple/index.html"]
    assert f'href="../../files/w.whl#sha256={"ab" * 32}"' in pages["simple/contextgw-module-vector/index.html"]


def test_connector_modules_carry_their_code_and_contextgw_does_not(modules):
    built = {m["name"]: m for m in modules.build()}
    sharepoint = built["sharepoint"]
    assert sharepoint["code"] == ["modules/sharepoint.py"] and sharepoint["requires"] == []
    with zipfile.ZipFile(modules.OUT / sharepoint["file"]) as zf:
        assert "class SharePointConnector" in zf.read("modules/sharepoint.py").decode()
        metadata = zf.read(f"contextgw_module_sharepoint-{sharepoint['version']}.dist-info/METADATA").decode()
    assert "Requires-Dist" not in metadata  # never `contextgw` itself, which pip could fetch from PyPI
    assert built["json-api"]["requires"] == ["jsonpath-ng>=1.6"] and built["vector"]["code"] == []
    assert not (ROOT / "modules" / "providers" / "saas.py").exists()  # the contextgw wheel ships no connector code


def test_every_built_version_is_recorded_so_a_forgotten_bump_fails(modules):
    built = modules.build()  # raises when content changed under a recorded version
    recorded = modules.recorded()
    assert all(recorded[m["name"]][m["version"]] == m["sha256"] for m in built), \
        "a new module version is not in modules/marketplace-builds.json: run `python scripts/modules.py build`"
    changed = [{**built[0], "sha256": "0" * 64}]
    assert modules.check(changed) == [f"{built[0]['name']} {built[0]['version']}"]


def test_code_modules_describe_themselves_and_register_entry_points(modules):
    built = {m["name"]: m for m in modules.build()}
    with zipfile.ZipFile(modules.OUT / built["github"]["file"]) as zf:
        info = f"contextgw_module_github-{built['github']['version']}.dist-info"
        manifest = json.loads(zf.read(f"{info}/contextgw-module.json"))
        points = zf.read(f"{info}/entry_points.txt").decode()
    assert manifest["title"] == "GitHub" and manifest["provides"]["connector:github-issues"] == "GitHubIssuesConnector"
    assert points.splitlines() == ["[contextgw.plugins]", "connector.github = modules.github:GitHubConnector",
                                   "connector.github-issues = modules.github:GitHubIssuesConnector"]
    with zipfile.ZipFile(modules.OUT / built["onnx"]["file"]) as zf:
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


def test_publishing_locks_new_versions_and_backfills_older_ones(modules, monkeypatch):
    monkeypatch.setattr(modules, "catalog", lambda: {"defaults": {"platforms": PLATFORMS}})
    locked, preferred = [], []

    def locker(requires, platforms, prefer=None):
        locked.append(tuple(requires))
        preferred.append(dict(prefer or {}))
        return {"lock": [f"{r}==1 --hash=sha256:x" for r in requires], "platforms": ["L", "M"]}

    old = {"file": "files/a.whl", "sha256": "1" * 64, "requires": ["old-dep"], "requires_contextgw": ">=0"}
    index = {"modules": {"notion": {"latest": "0.1.0", "versions": {"0.1.0": old}}}}
    new = {"name": "notion", "version": "0.2.0", "file": "files/b.whl", "sha256": "2" * 64, "size": 3,
           "requires": ["new-dep"], "requires_contextgw": ">=0", "title": "Notion", "description": "Pages.",
           "provides": {"connector:notion": "NotionConnector"}}
    index, added = modules.publish(index, [new], locker)
    notion = index["modules"]["notion"]
    assert [m["version"] for m in added] == ["0.2.0"] and notion["latest"] == "0.2.0" and notion["title"] == "Notion"
    assert notion["versions"]["0.2.0"]["lock"] == ["new-dep==1 --hash=sha256:x"]
    assert notion["versions"]["0.1.0"]["lock"] == ["old-dep==1 --hash=sha256:x"]  # published before locks
    assert sorted(locked) == [("new-dep",), ("old-dep",)]
    assert preferred[0] == {} and preferred[1] == pinned_first(locked[0])  # later locks prefer earlier pins
    _, again = modules.publish(index, [new], locker)
    assert again == [] and len(locked) == 2  # a locked version is never locked again
    with pytest.raises(SystemExit, match="already published with other content: notion 0.2.0"):
        modules.publish(index, [{**new, "sha256": "9" * 64}], locker)


def test_a_mirror_copies_the_signed_index_unchanged_and_only_locked_files(modules, tmp_path):
    keep, other = "a" * 64, "b" * 64
    index = {"modules": {"json-api": {"versions": {"0.1.0": {
        "file": "files/contextgw_module_json_api-0.1.0-py3-none-any.whl", "sha256": "c" * 64,
        "lock": [f"jsonpath-ng==1.7.0 --hash=sha256:{keep}"]}}}}}
    pypi = {"urls": [{"filename": "jsonpath_ng-1.7.0-py3-none-any.whl", "url": "https://files/keep",
                      "digests": {"sha256": keep}},
                     {"filename": "jsonpath_ng-1.7.0.tar.gz", "url": "https://files/other",
                      "digests": {"sha256": other}}]}
    served = {"https://m/index.json": json.dumps(index).encode(), "https://m/index.json.sig": b"sig",
              "https://m/files/contextgw_module_json_api-0.1.0-py3-none-any.whl": b"wheel",
              "https://pypi.org/pypi/jsonpath-ng/1.7.0/json": json.dumps(pypi).encode(), "https://files/keep": b"dep"}
    modules.mirror("https://m/", str(tmp_path), fetch=served.__getitem__)
    assert (tmp_path / "index.json").read_bytes() == served["https://m/index.json"]  # still matches its signature
    assert (tmp_path / "deps" / "jsonpath_ng-1.7.0-py3-none-any.whl").read_bytes() == b"dep"
    assert not (tmp_path / "deps" / "jsonpath_ng-1.7.0.tar.gz").exists()
    assert f"#sha256={keep}" in (tmp_path / "deps" / "index.html").read_text()
    assert (tmp_path / "simple" / "contextgw-module-json-api" / "index.html").exists()


def test_platforms_expand_to_every_tag_they_accept(modules):
    linux = modules.tags("manylinux_2_28_x86_64")
    assert linux[0] == "manylinux_2_28_x86_64" and "manylinux_2_17_x86_64" in linux
    assert linux[-1] == "manylinux2014_x86_64"
    mac = modules.tags("macosx_14_0_arm64")
    assert {"macosx_14_0_arm64", "macosx_11_0_arm64", "macosx_11_0_universal2", "macosx_10_9_universal2"} <= set(mac)
    assert not any(t.endswith("x86_64") for t in mac) and modules.tags("win_amd64") == ["win_amd64"]


def test_the_image_bundles_every_module_it_can_lock(modules, tmp_path, monkeypatch):
    from types import SimpleNamespace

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
    cfg = SimpleNamespace(console_marketplace=None, console_marketplace_key=None)
    assert market.source(cfg) == str(tmp_path / "bundle")
    assert market.signed_index(market.source(cfg), None)["modules"] == index["modules"]  # no key: it is the image's
