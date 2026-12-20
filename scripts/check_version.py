# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Fail unless pyproject.toml, src/core/model.py and the newest CHANGELOG entry agree, and with the tag when given."""

import re
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODEL = ROOT / "src/core/model.py"
tag = sys.argv[1].removeprefix("v") if len(sys.argv) > 1 else None
model = re.search(r'^VERSION = "([^"]+)"', MODEL.read_text(), re.MULTILINE)
changelog = re.search(r"^## \[(\d[^\]]*)\]", (ROOT / "CHANGELOG.md").read_text(), re.MULTILINE)
versions = {
    "pyproject.toml": tomllib.loads((ROOT / "pyproject.toml").read_text())["project"]["version"],
    "src/core/model.py": model[1],
    "CHANGELOG.md": changelog[1],
}
if tag:
    versions["tag"] = tag
print(versions)
sys.exit(0 if len(set(versions.values())) == 1 else 1)
