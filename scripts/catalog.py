# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Write the website's marketplace catalogue from the same registry the console shows."""

import json
from pathlib import Path

from contextgw.core import plugins
from contextgw.extensions.connector_forms import FORMS
from contextgw.extensions.console import OTHER_MODULES, PLUGIN_INFO

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "website" / "src" / "data" / "catalog.json"


def build() -> dict:
    found = [(kind, name) for kind, names in plugins.BUILTIN.items() for name in names]
    found += [(kind, name) for _, kind, name in OTHER_MODULES]
    parts = [{"kind": kind, "name": name, "description": PLUGIN_INFO.get((kind, name), "").replace("`", ""),
              "module": plugins.MARKETPLACE.get((kind, name)),
              **({"form": FORMS[name]} if kind == "connector" and name in FORMS else {})} for kind, name in found]
    modules = [{"name": name, "title": m["title"], "description": m["description"].replace("`", ""),
                "version": m["version"]} for name, m in plugins.MODULES.items()]
    return {"parts": parts, "modules": modules}


if __name__ == "__main__":
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(build(), indent=2) + "\n")
    print(f"wrote {OUT}")
