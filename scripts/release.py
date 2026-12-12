# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Cut a release: bump the version in pyproject.toml, src/core/model.py and CHANGELOG.md, check, commit, tag and push.

  python scripts/release.py 0.4.8 [--dry-run]

The CHANGELOG's [Unreleased] section becomes the new version's, so write the notes there first.
"""

import re
import subprocess
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REPO = "https://github.com/context2/contextgw"


def run(*cmd: str) -> None:
    print("$", " ".join(cmd))
    subprocess.run(cmd, cwd=ROOT, check=True)


def edit(path: str, pattern: str, replacement: str) -> None:
    file = ROOT / path
    text, count = re.subn(pattern, replacement, file.read_text(), count=1, flags=re.MULTILINE)
    if count != 1:
        sys.exit(f"{path}: nothing matched {pattern!r}")
    file.write_text(text)


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    dry = "--dry-run" in sys.argv
    if len(args) != 1 or not re.fullmatch(r"\d+\.\d+\.\d+", args[0]):
        sys.exit(__doc__)
    version = args[0]
    changelog = (ROOT / "CHANGELOG.md").read_text()
    previous = re.search(r"^## \[(\d[^\]]*)\]", changelog, re.MULTILINE)[1]
    unreleased = re.search(r"^## \[Unreleased\]\n(.*?)^## \[", changelog, re.MULTILINE | re.DOTALL)
    if not unreleased or not unreleased[1].strip():
        sys.exit("CHANGELOG.md has no notes under [Unreleased]")
    if subprocess.run(["git", "status", "--porcelain"], cwd=ROOT, capture_output=True, text=True).stdout.strip():
        print("note: the working tree has changes; they go into the release commit")
    originals = {name: (ROOT / name).read_text() for name in ("pyproject.toml", "src/core/model.py", "CHANGELOG.md")}
    edit("pyproject.toml", r'^version = "[^"]+"', f'version = "{version}"')
    edit("src/core/model.py", r'^VERSION = "[^"]+"', f'VERSION = "{version}"')
    edit("CHANGELOG.md", r"^## \[Unreleased\]\n", f"## [Unreleased]\n\n## [{version}] - {date.today().isoformat()}\n")
    edit("CHANGELOG.md", r"^\[Unreleased\]: .*$",
         f"[Unreleased]: {REPO}/compare/v{version}...HEAD\n[{version}]: {REPO}/compare/v{previous}...v{version}")
    run(sys.executable, "scripts/check_version.py", f"v{version}")
    run(sys.executable, "-m", "ruff", "check", ".")
    run(sys.executable, "scripts/check_comments.py")
    if dry:
        for name, text in originals.items():
            (ROOT / name).write_text(text)
        print("dry run: files restored, nothing committed")
        return 0
    run("git", "add", "-A")
    run("git", "commit", "-m", f"chore: release {version}")
    run("git", "tag", f"v{version}")
    run("git", "push", "origin", "HEAD", f"v{version}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
