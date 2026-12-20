# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Fail when a commit message credits Claude or Anthropic: a file given as an argument, or the commits of a range."""

import re
import subprocess
import sys
from pathlib import Path

CREDIT = re.compile(r"co-authored-by:.*(claude|anthropic)|generated with.*claude|noreply@anthropic\.com", re.IGNORECASE)


def messages(argument: str) -> list[str]:
    path = Path(argument)
    if path.is_file():
        return [path.read_text()]
    log = subprocess.run(["git", "log", "--format=%B%x00", argument], capture_output=True, text=True, check=True)
    return log.stdout.split("\0")


if __name__ == "__main__":
    bad = [m.strip().splitlines()[0] for m in messages(sys.argv[1]) if m.strip() and CREDIT.search(m)]
    print("\n".join(f"credits Claude: {line}" for line in bad) or "no Claude credit in commit messages")
    sys.exit(1 if bad else 0)
