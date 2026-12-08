# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Write the website's marketplace catalogue from the same registry the console shows."""

import json
import tomllib
from pathlib import Path

from cx.core import plugins
from cx.extensions.console import EXTRA_INFO, NEEDS, OTHER_MODULES, PLUGIN_INFO

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "website" / "src" / "data" / "catalog.json"


def build() -> dict:
    found = [(kind, name, NEEDS.get(name)) for kind, names in plugins.BUILTIN.items() for name in names]
    found += [(kind, name, extra) for _, kind, name, extra in OTHER_MODULES]
    parts = [{"kind": kind, "name": name, "description": PLUGIN_INFO.get((kind, name), "").replace("`", ""),
              "module": extra} for kind, name, extra in found]
    listed = tomllib.loads((ROOT / "modules" / "marketplace.toml").read_text())["modules"]
    modules = [{"name": name, "title": EXTRA_INFO[name][0], "description": EXTRA_INFO[name][1].replace("`", ""),
                "version": version} for name, version in listed.items()]
    return {"parts": parts, "modules": modules}


if __name__ == "__main__":
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(build(), indent=2) + "\n")
    print(f"wrote {OUT}")
