# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Check the contextgw package as users get it."""

import json
import shutil
import subprocess
import sys
import tempfile
import venv
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# Measured at 143.8 MB and 90 packages on macOS arm64 with Python 3.13 (December 2026); Linux wheels differ in size.
SIZE_MB = 180  # installed size of `pip install contextgw` and its dependencies, in MB, psycopg included
PACKAGES = 93  # distributions `pip install contextgw` installs, contextgw included; jsonpath-ng for the built-in json connector

PROBE = """
import json
from contextgw.core import plugins
found = {}
for name, spec in [("sharepoint", {"token": "t", "drive": "d"}), ("s3", {"bucket": "b", "access_key": "a",
                                                                         "secret_key": "s"}),
                   ("json", {"url": "https://example.com/x"})]:
    found[name] = type(plugins.load("connector", {"type": name, **spec})).__module__
print(json.dumps(found))
"""


def run(*args: str, **kwargs) -> str:
    done = subprocess.run(args, capture_output=True, text=True, **kwargs)
    if done.returncode:
        raise SystemExit(f"failed: {' '.join(args)}\n{done.stderr[-2000:]}")
    return done.stdout


def size_mb(folder: Path) -> float:
    return sum(f.stat().st_size for f in folder.rglob("*") if f.is_file()) / 1e6


def main() -> None:
    work = Path(tempfile.mkdtemp(prefix="contextgw-package-"))
    try:
        run(sys.executable, "-m", "pip", "wheel", "--quiet", "--no-deps", "-w", str(work / "wheels"), str(ROOT))
        wheel = next((work / "wheels").glob("contextgw-*.whl"))
        names = zipfile.ZipFile(wheel).namelist()
        connectors = [n for n in names if n.startswith("contextgw/connectors/") and n.endswith(".py")]
        if len(connectors) < 13:
            raise SystemExit(f"the contextgw wheel is missing connector code: {connectors}")
        print(f"contextgw wheel: {wheel.name}, {len(names)} files, {len(connectors)} connector files")

        venv.create(work / "env", with_pip=True)
        python = str(work / "env" / ("Scripts" if sys.platform == "win32" else "bin") / "python")
        run(python, "-m", "pip", "install", "--quiet", str(wheel))
        site = Path(run(python, "-c", "import sysconfig; print(sysconfig.get_paths()['purelib'])").strip())
        installed = json.loads(run(python, "-m", "pip", "list", "--format", "json"))
        count = len([p for p in installed if p["name"] not in ("pip", "setuptools", "wheel")])
        size = size_mb(site) - size_mb(site / "pip") if (site / "pip").exists() else size_mb(site)
        print(f"core install: {size:.1f} MB of {SIZE_MB} MB, {count} of {PACKAGES} packages")
        over = ([f"{size:.1f} MB > {SIZE_MB} MB"] if size > SIZE_MB else []) + \
            ([f"{count} packages > {PACKAGES}"] if count > PACKAGES else [])
        if over:
            raise SystemExit(f"the core install is over budget: {', '.join(over)}")

        loaded = json.loads(run(python, "-c", PROBE, cwd=work))
        if not all(v.startswith("contextgw.connectors.") for v in loaded.values()):
            raise SystemExit(f"connectors did not load from the core install: {loaded}")
        print("connectors: built in, and load without installing a module")
    finally:
        shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    main()
