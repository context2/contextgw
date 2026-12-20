# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Fail on multi-line docstrings and runs of full-line # comments in the project's Python files."""

import ast
import io
import subprocess
import sys
import tokenize
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FOLDERS = ("src", "modules", "tests", "scripts", "examples")


def files() -> list[Path]:
    out = subprocess.run(["git", "ls-files", *[f"{f}/**/*.py" for f in FOLDERS], *[f"{f}/*.py" for f in FOLDERS]],
                         cwd=ROOT, capture_output=True, text=True, check=True).stdout.split()
    return sorted({ROOT / name for name in out})


def problems(path: Path) -> list[str]:
    source = path.read_text()
    name = path.relative_to(ROOT)
    found = []
    for node in ast.walk(ast.parse(source)):
        if not isinstance(node, ast.Module | ast.ClassDef | ast.FunctionDef | ast.AsyncFunctionDef) or not node.body:
            continue
        first = node.body[0]
        value = first.value if isinstance(first, ast.Expr) else None
        if isinstance(value, ast.Constant) and isinstance(value.value, str) and first.end_lineno != first.lineno:
            found.append(f"{name}:{first.lineno}: multi-line docstring")
    tokens = tokenize.generate_tokens(io.StringIO(source).readline)
    full = [t.start[0] for t in tokens if t.type == tokenize.COMMENT and t.line.strip().startswith("#")
            and not t.string.startswith(("#!", "# noqa"))]
    pairs = zip(full, full[1:], strict=False)
    found += [f"{name}:{b}: comment continues on the next line" for a, b in pairs if b == a + 1]
    return found


if __name__ == "__main__":
    bad = [line for path in files() for line in problems(path)]
    print("\n".join(bad) or "no multi-line comments")
    sys.exit(1 if bad else 0)
