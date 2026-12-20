# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The website's marketplace catalogue matches the registry."""
import importlib.util
import json

from ..conftest import ROOT


def test_the_website_catalogue_is_current():
    spec = importlib.util.spec_from_file_location("contextgw_catalog_script", ROOT / "scripts" / "catalog.py")
    script = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(script)
    built = script.build()
    assert json.loads(script.OUT.read_text()) == built, "run: python scripts/catalog.py"
    assert all(part["description"] for part in built["parts"])
