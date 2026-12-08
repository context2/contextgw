# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Marketplace module builds: reproducible wheels whose dependencies are an extra's requirements."""
import importlib.util
import json
import zipfile

import pytest

from ..conftest import ROOT


@pytest.fixture
def modules(tmp_path, monkeypatch):
    spec = importlib.util.spec_from_file_location("cx_modules_script", ROOT / "scripts" / "modules.py")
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
        metadata = zf.read("cx_module_vector-0.1.0.dist-info/METADATA").decode()
        manifest = json.loads(zf.read("cx_module_vector-0.1.0.dist-info/cx-module.json"))
    assert "Name: cx-module-vector" in metadata and "Requires-Dist: sentence-transformers>=3" in metadata
    assert manifest["requires_cx"] == vector["requires_cx"]


def test_nested_extras_expand_to_their_own_requirements(modules):
    extras = {"vector": ["numpy>=1"], "train": ["cx[vector]", "datasets>=2"]}
    assert modules.requirements("train", extras) == ["numpy>=1", "datasets>=2"]
    with pytest.raises(SystemExit):
        modules.requirements("a", {"a": ["cx[b]"], "b": ["cx[a]"]})


def test_the_pep503_index_links_each_wheel_with_its_sha256(modules):
    index = {"modules": {"vector": {"versions": {"0.1.0": {"file": "files/w.whl", "sha256": "ab" * 32}}}}}
    pages = modules._simple(index)
    assert 'href="cx-module-vector/"' in pages["simple/index.html"]
    assert f'href="../../files/w.whl#sha256={"ab" * 32}"' in pages["simple/cx-module-vector/index.html"]


def test_connector_modules_carry_their_code_and_cx_does_not(modules):
    built = {m["name"]: m for m in modules.build()}
    sharepoint = built["sharepoint"]
    assert sharepoint["code"] == ["cxmodules/sharepoint.py"] and sharepoint["requires"] == []
    with zipfile.ZipFile(modules.OUT / sharepoint["file"]) as zf:
        assert "class SharePointConnector" in zf.read("cxmodules/sharepoint.py").decode()
        metadata = zf.read("cx_module_sharepoint-0.1.0.dist-info/METADATA").decode()
    assert "Requires-Dist" not in metadata  # never `cx` itself, which pip could fetch from PyPI
    assert built["json-api"]["requires"] == ["jsonpath-ng>=1.6"] and built["vector"]["code"] == []
    assert not (ROOT / "modules" / "providers" / "saas.py").exists()  # the cx wheel ships no connector code
